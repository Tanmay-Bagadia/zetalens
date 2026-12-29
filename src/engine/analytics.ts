import { PATTERN_LABELS, getPatternOp, isQuantPattern } from './classifier';
import {
  FATIGUE_BUCKET_SEC,
  FATIGUE_SLIVER_MS,
  HESITATION_MIN_THINK_EXCESS_MS,
  HESITATION_MIN_THINK_MS,
  HESITATION_THINK_MULTIPLIER,
  MIN_PAR_FLOOR_MS,
  MIN_SAMPLES_FOR_STATS,
  PAR_LOOKBACK,
  PAR_PERCENTILE,
  STALL_MEDIAN_MULTIPLIER,
} from './config';
import { deserializeRational, toSafeInt } from './rational';
import type {
  AttemptRecord,
  FatigueBucket,
  HesitationInfo,
  HesitationReason,
  Operation,
  PatternTag,
  SessionRecord,
} from './types';

/**
 * Returns actual elapsed duration in ms for a session:
 * - For timed sessions (e.g. 80-in-8 finished early in 55s), caps wall elapsed at allotted durationMs.
 * - For untimed deliberate sessions, uses actual elapsed wall time (30s fallback if unavailable).
 */
export function getSessionElapsedMs(session: SessionRecord): number {
  const rawElapsed =
    session.endedAt > session.startedAt
      ? Math.max(1000, session.endedAt - session.startedAt)
      : null;
  if (session.config.durationMs !== null) {
    if (rawElapsed !== null) {
      return Math.min(session.config.durationMs, rawElapsed);
    }
    return session.config.durationMs;
  }
  return rawElapsed ?? 30_000;
}

export const STALL_MULTIPLIER = STALL_MEDIAN_MULTIPLIER;
export const MIN_SAMPLES_FOR_USER_MEDIAN = MIN_SAMPLES_FOR_STATS;
export { PAR_LOOKBACK, STALL_MEDIAN_MULTIPLIER };

export interface RobustStats {
  readonly count: number;
  readonly median: number;
  readonly q1: number;
  readonly q3: number;
  readonly iqr: number;
  readonly trimmedMean: number;
  readonly mean: number;
}

export interface ShiftedLogNormalFit {
  readonly shiftMs: number;
  readonly mu: number;
  readonly sigma: number;
  readonly predictedP90Ms: number;
}

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0] ?? 0;
  const idx = (sorted.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const loVal = sorted[lo] ?? 0;
  const hiVal = sorted[hi] ?? loVal;
  return loVal + (hiVal - loVal) * (idx - lo);
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

export function computeRobustStats(values: readonly number[]): RobustStats {
  if (values.length === 0) {
    return { count: 0, median: 0, q1: 0, q3: 0, iqr: 0, trimmedMean: 0, mean: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25);
  const q3 = percentile(sorted, 0.75);
  const med = percentile(sorted, 0.5);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;

  const trim = sorted.length >= 5 ? Math.max(1, Math.floor(sorted.length * 0.1)) : 0;
  const core = trim > 0 ? sorted.slice(trim, sorted.length - trim) : sorted;
  const trimmedMean = core.reduce((acc, v) => acc + v, 0) / core.length;

  return {
    count: sorted.length,
    median: Math.round(med),
    q1: Math.round(q1),
    q3: Math.round(q3),
    iqr: Math.round(q3 - q1),
    trimmedMean: Math.round(trimmedMean),
    mean: Math.round(mean),
  };
}

/** Method-of-moments shifted log-normal fit for tail latency characterization. */
export function fitShiftedLogNormal(values: readonly number[]): ShiftedLogNormalFit | null {
  if (values.length < 8) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const minVal = sorted[0] ?? 0;
  const shiftMs = Math.max(0, minVal * 0.7);
  const logs = sorted.map((v) => Math.log(Math.max(1, v - shiftMs)));
  const mu = logs.reduce((acc, x) => acc + x, 0) / logs.length;
  const variance = logs.reduce((acc, x) => acc + (x - mu) * (x - mu), 0) / logs.length;
  const sigma = Math.sqrt(Math.max(1e-6, variance));
  // 90th percentile z = 1.2816
  const predictedP90Ms = Math.round(shiftMs + Math.exp(mu + 1.2816 * sigma));
  return {
    shiftMs: Math.round(shiftMs),
    mu: Number(mu.toFixed(3)),
    sigma: Number(sigma.toFixed(3)),
    predictedP90Ms,
  };
}

export function computeGlobalMedian(attempts: readonly AttemptRecord[]): number | null {
  const solved = attempts
    .filter((a) => a.correct && !a.timedOut)
    .map((a) => a.totalMs);
  if (solved.length < MIN_SAMPLES_FOR_STATS) return null;
  return Math.round(median(solved));
}

export function computeOpMedians(
  attempts: readonly AttemptRecord[],
): Partial<Record<Operation, number>> {
  const byOp: Record<Operation, number[]> = { add: [], sub: [], mul: [], div: [] };
  for (const a of attempts) {
    if (a.correct && !a.timedOut) {
      byOp[a.op].push(a.totalMs);
    }
  }
  const result: Partial<Record<Operation, number>> = {};
  for (const op of ['add', 'sub', 'mul', 'div'] as const) {
    if (byOp[op].length >= MIN_SAMPLES_FOR_STATS) {
      result[op] = Math.round(median(byOp[op]));
    }
  }
  return result;
}

/**
 * Hierarchical personal empirical target (P25 of clean solves, zero hardcoded ms guesses):
 * 1. Clean solves for this exact pattern (newest PAR_LOOKBACK)
 * 2. Classic only: clean solves for this same-tier operation (newest PAR_LOOKBACK)
 * 3. Clean solves in the same tier (Classic vs Quant) overall (newest PAR_LOOKBACK)
 * 4. null (never mixes Classic speeds into Quant/2x2/Missing-operand targets)
 */
export function computePatternParMs(
  attempts: readonly AttemptRecord[],
  tag: PatternTag,
): number | null {
  const cleanAll = attempts
    .filter((a) => a.correct && !a.timedOut && a.wrongAttempts.length === 0)
    .sort((a, b) => b.timestamp - a.timestamp);

  const byTag = cleanAll.filter((a) => a.primaryTag === tag).slice(0, PAR_LOOKBACK);
  if (byTag.length >= MIN_SAMPLES_FOR_STATS) {
    const sorted = byTag.map((a) => a.totalMs).sort((a, b) => a - b);
    return Math.max(MIN_PAR_FLOOR_MS, Math.round(percentile(sorted, PAR_PERCENTILE)));
  }

  const isQuant = isQuantPattern(tag);
  const sameTier = cleanAll.filter((a) => isQuantPattern(a.primaryTag) === isQuant);

  if (!isQuant) {
    const op = getPatternOp(tag);
    const byOp = sameTier.filter((a) => a.op === op).slice(0, PAR_LOOKBACK);
    if (byOp.length >= MIN_SAMPLES_FOR_STATS) {
      const sorted = byOp.map((a) => a.totalMs).sort((a, b) => a - b);
      return Math.max(MIN_PAR_FLOOR_MS, Math.round(percentile(sorted, PAR_PERCENTILE)));
    }
  }

  const tierSlice = sameTier.slice(0, PAR_LOOKBACK);
  if (tierSlice.length >= MIN_SAMPLES_FOR_STATS) {
    const sorted = tierSlice.map((a) => a.totalMs).sort((a, b) => a - b);
    return Math.max(MIN_PAR_FLOOR_MS, Math.round(percentile(sorted, PAR_PERCENTILE)));
  }

  return null;
}

/**
 * Pattern/tier-scoped median baseline for stall detection so Classic speeds
 * never falsely flag Quant, 2x2, or Missing-operand solves as stalls.
 */
export function computeStallBaselineMs(
  attempts: readonly AttemptRecord[],
  attempt: Pick<AttemptRecord, 'primaryTag' | 'op'>,
): number | null {
  const solvedAll = attempts
    .filter((a) => a.correct && !a.timedOut)
    .sort((a, b) => b.timestamp - a.timestamp);

  const byTag = solvedAll.filter((a) => a.primaryTag === attempt.primaryTag).slice(0, PAR_LOOKBACK);
  if (byTag.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(byTag.map((a) => a.totalMs)));
  }

  const isQuant = isQuantPattern(attempt.primaryTag);
  const sameTier = solvedAll.filter((a) => isQuantPattern(a.primaryTag) === isQuant);

  const sameTierOp = sameTier.filter((a) => a.op === attempt.op).slice(0, PAR_LOOKBACK);
  if (sameTierOp.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(sameTierOp.map((a) => a.totalMs)));
  }

  const tierSlice = sameTier.slice(0, PAR_LOOKBACK);
  if (tierSlice.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(tierSlice.map((a) => a.totalMs)));
  }

  return null;
}

export const HESITATION_REASON_LABELS: Record<HesitationReason, string> = {
  wrong_try: 'Retried',
  slow_start: 'Slow start',
  backspaced: 'Backspaced',
  stalled: 'Stalled',
};

/**
 * Pattern/tier-scoped median thinkMs baseline for hesitation ("slow start") detection
 * so Classic speeds never falsely flag Quant, 2x2, or Missing-operand solves.
 */
export function computeThinkBaselineMs(
  attempts: readonly AttemptRecord[],
  attempt: Pick<AttemptRecord, 'primaryTag' | 'op'>,
): number | null {
  const solvedAll = attempts
    .filter((a) => a.correct && !a.timedOut && a.thinkMs > 0)
    .sort((a, b) => b.timestamp - a.timestamp);

  const byTag = solvedAll.filter((a) => a.primaryTag === attempt.primaryTag).slice(0, PAR_LOOKBACK);
  if (byTag.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(byTag.map((a) => a.thinkMs)));
  }

  const isQuant = isQuantPattern(attempt.primaryTag);
  const sameTier = solvedAll.filter((a) => isQuantPattern(a.primaryTag) === isQuant);

  const sameTierOp = sameTier.filter((a) => a.op === attempt.op).slice(0, PAR_LOOKBACK);
  if (sameTierOp.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(sameTierOp.map((a) => a.thinkMs)));
  }

  const tierSlice = sameTier.slice(0, PAR_LOOKBACK);
  if (tierSlice.length >= MIN_SAMPLES_FOR_STATS) {
    return Math.round(median(tierSlice.map((a) => a.thinkMs)));
  }

  return null;
}

/**
 * Classifies a correct, non-timed-out solve where the user hesitated, paused, or self-edited.
 * Derived purely from existing AttemptRecord fields (zero schema migration required).
 */
export function classifyHesitation(
  attempt: AttemptRecord,
  thinkBaselineMs: number | null,
): HesitationInfo {
  if (!attempt.correct || attempt.timedOut) {
    return {
      isHesitation: false,
      reasons: [],
      primaryReason: null,
      label: null,
      thinkBaselineMs,
    };
  }

  const reasons: HesitationReason[] = [];
  if (attempt.wrongAttempts.length > 0) {
    reasons.push('wrong_try');
  }
  if (
    thinkBaselineMs !== null &&
    attempt.thinkMs >= HESITATION_MIN_THINK_MS &&
    attempt.thinkMs - thinkBaselineMs >= HESITATION_MIN_THINK_EXCESS_MS &&
    attempt.thinkMs > thinkBaselineMs * HESITATION_THINK_MULTIPLIER
  ) {
    reasons.push('slow_start');
  }
  if (attempt.backspaceCount > 0 && attempt.wrongAttempts.length === 0) {
    reasons.push('backspaced');
  }
  if (attempt.stalled) {
    reasons.push('stalled');
  }

  const primaryReason = reasons[0] ?? null;
  return {
    isHesitation: reasons.length > 0,
    reasons,
    primaryReason,
    label: primaryReason ? HESITATION_REASON_LABELS[primaryReason] : null,
    thinkBaselineMs,
  };
}

export function classifySessionHesitations(
  attempts: readonly AttemptRecord[],
  historicalAttempts?: readonly AttemptRecord[],
): Map<string, HesitationInfo> {
  const pool: AttemptRecord[] = [];
  if (historicalAttempts && historicalAttempts.length > 0) {
    const existingIds = new Set<string>();
    for (const a of historicalAttempts) {
      existingIds.add(a.id);
      pool.push(a);
    }
    for (const a of attempts) {
      if (!existingIds.has(a.id)) {
        pool.push(a);
      }
    }
  } else {
    pool.push(...attempts);
  }

  const baselineCache = new Map<string, number | null>();
  const out = new Map<string, HesitationInfo>();

  for (const a of attempts) {
    const key = `${a.primaryTag}|${a.op}`;
    let baseline = baselineCache.get(key);
    if (baseline === undefined) {
      baseline = computeThinkBaselineMs(pool, a);
      baselineCache.set(key, baseline);
    }
    out.set(a.id, classifyHesitation(a, baseline));
  }

  return out;
}

export function countHesitationBreakdown(
  attempts: readonly AttemptRecord[],
  hesitations: ReadonlyMap<string, HesitationInfo>,
): { total: number; pauseCount: number; editCount: number } {
  let pauseCount = 0;
  let editCount = 0;

  for (const a of attempts) {
    const h = hesitations.get(a.id);
    if (!h || !h.isHesitation || !h.primaryReason) continue;
    if (h.primaryReason === 'wrong_try' || h.primaryReason === 'backspaced') {
      editCount += 1;
    } else {
      pauseCount += 1;
    }
  }

  return { total: pauseCount + editCount, pauseCount, editCount };
}

export function computeFatigueSplits(
  attempts: readonly AttemptRecord[],
  totalDurationMs: number,
  bucketSec = FATIGUE_BUCKET_SEC,
): FatigueBucket[] {
  const bucketMs = bucketSec * 1000;
  const maxElapsed = attempts.reduce((m, a) => Math.max(m, a.elapsedInSessionMs), 0);
  const spanMs = Math.max(bucketMs, Math.max(totalDurationMs, maxElapsed + 1));
  const fullBuckets = Math.floor(spanMs / bucketMs);
  const remMs = spanMs % bucketMs;
  const numBuckets = Math.max(
    1,
    Math.min(20, fullBuckets + (remMs >= FATIGUE_SLIVER_MS ? 1 : 0)),
  );

  const buckets: FatigueBucket[] = [];
  for (let i = 0; i < numBuckets; i += 1) {
    const startMs = i * bucketMs;
    const isLast = i === numBuckets - 1;
    const endMs = isLast ? spanMs : Math.min(spanMs, (i + 1) * bucketMs);
    const items = attempts.filter((a) =>
      isLast
        ? a.elapsedInSessionMs >= startMs
        : a.elapsedInSessionMs >= startMs && a.elapsedInSessionMs < endMs,
    );
    const correct = items.filter((a) => a.correct);
    const wrong = items.filter((a) => !a.correct && !a.timedOut);
    const activeSec = Math.max(1, (endMs - startMs) / 1000);
    buckets.push({
      startSec: Math.round(startMs / 1000),
      endSec: Math.round(endMs / 1000),
      count: items.length,
      correctCount: correct.length,
      solvesPerMin: Number(((correct.length / activeSec) * 60).toFixed(1)),
      medianTotalMs: Math.round(median(correct.map((a) => a.totalMs))),
      medianThinkMs: Math.round(median(correct.map((a) => a.thinkMs))),
      errorRate: items.length > 0 ? Number((wrong.length / items.length).toFixed(3)) : 0,
      stallCount: items.filter((a) => a.stalled).length,
    });
  }
  return buckets;
}

export interface HeatmapCell {
  readonly key: string;
  readonly rowLabel: string;
  readonly colLabel: string;
  readonly count: number;
  readonly solvedCount: number;
  readonly medianMs: number | null;
  readonly parMs: number | null;
  readonly mistakeRate: number;
  readonly deltaMs: number | null;
  readonly ratio: number | null;
  readonly drillTag: PatternTag;
}

export interface OperationHeatmap {
  readonly rows: readonly string[];
  readonly cols: readonly string[];
  readonly cells: readonly HeatmapCell[]; // flattened row-major
}

function makeCell(
  rowLabel: string,
  colLabel: string,
  items: readonly AttemptRecord[],
  parMs: number | null,
  drillTag: PatternTag,
): HeatmapCell {
  const solved = items.filter((a) => a.correct && !a.timedOut);
  const mistakes = items.filter((a) => a.wrongAttempts.length > 0 || !a.correct);
  const med = solved.length > 0 ? Math.round(median(solved.map((a) => a.totalMs))) : null;
  return {
    key: `${rowLabel}|${colLabel}`,
    rowLabel,
    colLabel,
    count: items.length,
    solvedCount: solved.length,
    medianMs: med,
    parMs,
    mistakeRate: items.length > 0 ? mistakes.length / items.length : 0,
    deltaMs: med !== null && parMs !== null ? med - parMs : null,
    ratio: med !== null && parMs !== null && parMs > 0 ? Number((med / parMs).toFixed(3)) : null,
    drillTag,
  };
}

function operandBucket(n: number): string {
  if (n <= 9) return '2–9';
  if (n <= 19) return '10–19';
  if (n <= 49) return '20–49';
  if (n <= 79) return '50–79';
  return '80–100';
}

export function buildMultiplicationHeatmap(attempts: readonly AttemptRecord[]): OperationHeatmap {
  const rows = Array.from({ length: 11 }, (_, i) => `\u00d7${i + 2}`);
  const cols = ['2–9', '10–19', '20–49', '50–79', '80–100'];
  const mulItems = attempts.filter((a) => a.op === 'mul' && a.kind === 'standard');
  const cells: HeatmapCell[] = [];

  for (let factor = 2; factor <= 12; factor += 1) {
    const rowLabel = `\u00d7${factor}`;
    const tag = `mul:x${factor}` as PatternTag;
    const parMs = computePatternParMs(attempts, tag);

    for (const colLabel of cols) {
      const matched = mulItems.filter((a) => {
        const l = toSafeInt(deserializeRational(a.left));
        const r = toSafeInt(deserializeRational(a.right));
        if (l === null || r === null) return false;
        const other = l === factor ? r : r === factor ? l : null;
        if (other === null) return false;
        // Canonical assignment when both operands in [2,12]: smaller operand picks row
        if (l >= 2 && l <= 12 && r >= 2 && r <= 12 && Math.min(l, r) !== factor) return false;
        return operandBucket(other) === colLabel;
      });
      cells.push(makeCell(rowLabel, colLabel, matched, parMs, tag));
    }
  }
  return { rows, cols, cells };
}

export function buildDivisionHeatmap(attempts: readonly AttemptRecord[]): OperationHeatmap {
  const rows = Array.from({ length: 11 }, (_, i) => `\u00f7${i + 2}`);
  const cols = ['2–9', '10–19', '20–49', '50–79', '80–100'];
  const divItems = attempts.filter((a) => a.op === 'div' && a.kind === 'standard');
  const cells: HeatmapCell[] = [];

  for (let divisor = 2; divisor <= 12; divisor += 1) {
    const rowLabel = `\u00f7${divisor}`;
    const tag = `div:by${divisor}` as PatternTag;
    const parMs = computePatternParMs(attempts, tag);

    for (const colLabel of cols) {
      const matched = divItems.filter((a) => {
        const d = toSafeInt(deserializeRational(a.right));
        const q = toSafeInt(deserializeRational(a.answer));
        if (d !== divisor || q === null) return false;
        return operandBucket(q) === colLabel;
      });
      cells.push(makeCell(rowLabel, colLabel, matched, parMs, tag));
    }
  }
  return { rows, cols, cells };
}

export function buildSubtractionHeatmap(attempts: readonly AttemptRecord[]): OperationHeatmap {
  const rows = ['0 borrows', '1 borrow', '2 borrows'];
  const cols = ['Same hundred', 'Crosses 100'];
  const subItems = attempts.filter((a) => a.op === 'sub' && a.kind === 'standard');
  const rowTags: PatternTag[] = ['sub:0borrow', 'sub:1borrow', 'sub:2borrow'];
  const cells: HeatmapCell[] = [];

  rows.forEach((rowLabel, idx) => {
    const tag = rowTags[idx] ?? 'sub:1borrow';
    const parMs = computePatternParMs(attempts, tag);
    for (const colLabel of cols) {
      const crosses = colLabel === 'Crosses 100';
      const matched = subItems.filter(
        (a) => a.patternTags.includes(tag) && a.patternTags.includes('sub:cross_100') === crosses,
      );
      cells.push(makeCell(rowLabel, colLabel, matched, parMs, tag));
    }
  });
  return { rows, cols, cells };
}

export function buildAdditionHeatmap(attempts: readonly AttemptRecord[]): OperationHeatmap {
  const rows = ['No carry', '1 carry', 'Multi-carry'];
  const cols = ['Sum < 100', 'Sum 100–149', 'Sum 150+'];
  const addItems = attempts.filter((a) => a.op === 'add' && a.kind === 'standard');
  const rowTags: PatternTag[] = ['add:no_carry', 'add:carry_10', 'add:carry_100'];
  const cells: HeatmapCell[] = [];

  rows.forEach((rowLabel, idx) => {
    const tag = rowTags[idx] ?? 'add:carry_10';
    const parMs = computePatternParMs(attempts, tag);
    for (const colLabel of cols) {
      const matched = addItems.filter((a) => {
        if (!a.patternTags.includes(tag)) return false;
        const ans = toSafeInt(deserializeRational(a.answer));
        if (ans === null) return false;
        if (colLabel === 'Sum < 100') return ans < 100;
        if (colLabel === 'Sum 100–149') return ans >= 100 && ans < 150;
        return ans >= 150;
      });
      cells.push(makeCell(rowLabel, colLabel, matched, parMs, tag));
    }
  });
  return { rows, cols, cells };
}

export function buildQuantHeatmap(attempts: readonly AttemptRecord[]): OperationHeatmap {
  const tags: PatternTag[] = [
    'mul:2x2_general',
    'mul:2x2_near_sq',
    'quant:percent',
    'quant:place_value',
    'quant:square',
    'quant:decimal_quarter',
    'quant:decimal_eighth',
    'quant:decimal_1dp',
    'quant:decimal_2dp',
    'quant:fraction_friendly',
    'quant:missing_op',
  ];
  const rows = tags.map((t) => PATTERN_LABELS[t]);
  const cols = ['Clean', 'With error/stall'];
  const cells: HeatmapCell[] = [];

  tags.forEach((tag, idx) => {
    const rowLabel = rows[idx] ?? tag;
    const parMs = computePatternParMs(attempts, tag);
    const matching = attempts.filter((a) => a.primaryTag === tag || a.patternTags.includes(tag));
    const clean = matching.filter((a) => a.correct && a.wrongAttempts.length === 0 && !a.stalled);
    const rough = matching.filter((a) => !a.correct || a.wrongAttempts.length > 0 || a.stalled);
    cells.push(makeCell(rowLabel, 'Clean', clean, parMs, tag));
    cells.push(makeCell(rowLabel, 'With error/stall', rough, parMs, tag));
  });
  return { rows, cols, cells };
}
