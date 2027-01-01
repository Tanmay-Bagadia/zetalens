import { classifySessionHesitations, computePatternParMs, median } from './analytics';
import { PATTERN_LABELS } from './classifier';
import { MIN_SAMPLES_FOR_STATS } from './config';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type ClassicBounds,
  type HesitationInfo,
  type PatternSummary,
  type PatternTag,
  type SessionRecord,
} from './types';

export type BenchmarkCategory = 'classic' | 'quant_sprint' | 'quant_80_in_8';

export type BenchmarkTierId = 'building' | 'baseline' | 'ready' | 'strong' | 'elite';

export type BenchmarkTone = 'bad' | 'warn' | 'good';

export interface BenchmarkTier {
  readonly id: BenchmarkTierId;
  readonly label: string;
  readonly minScore: number;
  readonly maxScore: number | null;
  readonly paceLabel: string;
  readonly tone: BenchmarkTone;
  readonly note: string;
}

export interface CategoryBenchmark {
  readonly category: BenchmarkCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly formatNote: string;
  readonly unit: 'pts' | 'net';
  readonly targetLine: number;
  readonly targetLabel: string;
  readonly bestReference: string;
  readonly scaleMin: number;
  readonly scaleMax: number;
  readonly ticks: readonly number[];
  readonly tiers: readonly BenchmarkTier[];
}

export interface CompanyBenchmark {
  readonly id: string;
  readonly company: string;
  readonly format: string;
  readonly classicTarget: number;
  readonly eightyIn8Pass: number | null;
  readonly eightyIn8Strong: number | null;
  readonly quantSprintTarget: number;
  readonly focus: string;
}

export type CompanyStatus = 'meets' | 'close' | 'building' | 'untested';

export interface NormalizedSessionScore {
  readonly category: BenchmarkCategory;
  readonly score: number;
  readonly rawScore: number;
  readonly isExtrapolated: boolean;
  readonly isCustomBounds: boolean;
  readonly isOfficial: boolean;
}

export interface SessionBenchmarkEval {
  readonly category: BenchmarkCategory;
  readonly score: number;
  readonly rawScore: number;
  readonly isExtrapolated: boolean;
  readonly isCustomBounds: boolean;
  readonly isOfficial: boolean;
  readonly tier: BenchmarkTier;
  readonly nextTier: BenchmarkTier | null;
  readonly pointsToNext: number;
  readonly progressPct: number;
  readonly headline: string;
}

export interface CategoryReadiness {
  readonly category: BenchmarkCategory;
  readonly label: string;
  readonly shortLabel: string;
  readonly unit: 'pts' | 'net';
  readonly sessionCount: number;
  readonly unqualifiedCount: number;
  readonly bestScore: number | null;
  readonly recentScore: number | null;
  readonly bestTier: BenchmarkTier | null;
  readonly nextTier: BenchmarkTier | null;
  readonly pointsToNext: number;
  readonly targetLine: number;
  readonly bestReference: string;
}

export interface SessionDiagnosis {
  readonly summary: string;
  readonly weakestTag: PatternTag | null;
  readonly weakestLabel: string | null;
  readonly nearMissCount: number;
}

export interface ReadinessOverview {
  readonly categories: readonly CategoryReadiness[];
  readonly bestByCategory: Partial<Record<BenchmarkCategory, number>>;
  readonly takeaways: readonly string[];
}

/** Human-readable seconds formatting for speeds (e.g. 1850ms -> "1.85s"). */
export function formatSpeed(ms: number): string {
  if (ms <= 0) return '\u2014';
  if (ms < 10_000) return `${(ms / 1000).toFixed(2)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Human-readable signed delta in seconds (e.g. -180ms -> "−0.18s", 420ms -> "+0.42s"). */
export function formatDeltaSpeed(deltaMs: number): string {
  if (deltaMs === 0) return '0.00s';
  const sign = deltaMs > 0 ? '+' : '\u2212';
  return `${sign}${(Math.abs(deltaMs) / 1000).toFixed(2)}s`;
}

/** Human-readable explanation of why a correct solve was flagged as a near-miss. */
export function formatHesitationDetail(
  info: HesitationInfo,
  attempt: AttemptRecord,
): string | null {
  if (!info.isHesitation || !info.primaryReason) return null;
  if (info.primaryReason === 'wrong_try') {
    const base = `Retried (${attempt.wrongAttempts.join(', ')}) before solving`;
    if (info.reasons.includes('slow_start') && info.thinkBaselineMs !== null) {
      return `${base} \u00b7 ${formatSpeed(attempt.thinkMs)} think vs ${formatSpeed(info.thinkBaselineMs)} typical`;
    }
    return base;
  }
  if (info.primaryReason === 'slow_start' && info.thinkBaselineMs !== null) {
    return `Slow start (${formatSpeed(attempt.thinkMs)} think vs ${formatSpeed(info.thinkBaselineMs)} typical)`;
  }
  if (info.primaryReason === 'backspaced') {
    return `Backspaced ${attempt.backspaceCount}\u00d7 before solving`;
  }
  return `Stalled (${formatSpeed(attempt.totalMs)} total)`;
}

export const CATEGORY_BENCHMARKS: Record<BenchmarkCategory, CategoryBenchmark> = {
  classic: {
    category: 'classic',
    label: 'Classic Zetamac (120s)',
    shortLabel: 'Classic (120s)',
    formatNote: 'Default bounds, auto-advance',
    unit: 'pts',
    targetLine: 60,
    targetLabel: '60+ Ready',
    bestReference: '75–95+ (top firms) · 100+ (peak)',
    scaleMin: 20,
    scaleMax: 110,
    ticks: [45, 60, 75, 95],
    tiers: [
      {
        id: 'building',
        label: 'Building',
        minScore: 0,
        maxScore: 44,
        paceLabel: '> 2.7s/q',
        tone: 'bad',
        note: 'Focus on instant recall of core add/sub/mul facts before pushing speed.',
      },
      {
        id: 'baseline',
        label: 'Baseline',
        minScore: 45,
        maxScore: 59,
        paceLabel: '2.0–2.7s/q',
        tone: 'warn',
        note: 'Mid-prep pace; still tight under timed online screening clocks.',
      },
      {
        id: 'ready',
        label: 'Interview Ready',
        minScore: 60,
        maxScore: 74,
        paceLabel: '1.6–2.0s/q',
        tone: 'good',
        note: 'Basic arithmetic fluency floor for trading and quant prep.',
      },
      {
        id: 'strong',
        label: 'Strong',
        minScore: 75,
        maxScore: 94,
        paceLabel: '1.3–1.6s/q',
        tone: 'good',
        note: 'Competitive speed margin across market-making and prop trading prep.',
      },
      {
        id: 'elite',
        label: 'Elite',
        minScore: 95,
        maxScore: null,
        paceLabel: '< 1.3s/q',
        tone: 'good',
        note: 'Top-percentile speed. Diminishing returns past ~80—shift extra prep to 80-in-8 accuracy & EV.',
      },
    ],
  },
  quant_80_in_8: {
    category: 'quant_80_in_8',
    label: '80-in-8 Simulation (Net)',
    shortLabel: '80-in-8 (Net)',
    formatNote: '8:00, +1 right / −1 wrong',
    unit: 'net',
    targetLine: 55,
    targetLabel: '55+ Pass',
    bestReference: '68–75+ net (ceiling 80)',
    scaleMin: 20,
    scaleMax: 80,
    ticks: [40, 55, 65, 73],
    tiers: [
      {
        id: 'building',
        label: 'Building',
        minScore: -80,
        maxScore: 39,
        paceLabel: 'High error drag or < 50 attempted',
        tone: 'bad',
        note: 'Cut −1 wrong answers first; steady 95%+ accuracy beats rushing.',
      },
      {
        id: 'baseline',
        label: 'Near Cutoff',
        minScore: 40,
        maxScore: 54,
        paceLabel: '~50–60 attempted',
        tone: 'warn',
        note: 'Close to screen threshold; eliminating 5–8 slips usually clears the pass bar.',
      },
      {
        id: 'ready',
        label: 'Passing Zone',
        minScore: 55,
        maxScore: 64,
        paceLabel: '~60–68 attempted, 94%+ acc',
        tone: 'good',
        note: 'Matches typical candidate-reported Optiver 80-in-8 passing line (~55–56+ net).',
      },
      {
        id: 'strong',
        label: 'Competitive',
        minScore: 65,
        maxScore: 72,
        paceLabel: '~68–75 attempted, 96%+ acc',
        tone: 'good',
        note: 'Safe margin for Optiver, Flow Traders, and IMC numerical screens.',
      },
      {
        id: 'elite',
        label: 'Elite',
        minScore: 73,
        maxScore: 80,
        paceLabel: '75–80 attempted, 97%+ acc',
        tone: 'good',
        note: 'Near-ceiling precision and pace across decimals, fractions, and missing operands.',
      },
    ],
  },
  quant_sprint: {
    category: 'quant_sprint',
    label: 'Quant Sprint (120s)',
    shortLabel: 'Quant Sprint (120s)',
    formatNote: '2×2, decimals, fractions, missing ?',
    unit: 'pts',
    targetLine: 28,
    targetLabel: '28+ Ready',
    bestReference: '38–50+ (top quant pace)',
    scaleMin: 5,
    scaleMax: 55,
    ticks: [18, 28, 38, 48],
    tiers: [
      {
        id: 'building',
        label: 'Building',
        minScore: 0,
        maxScore: 17,
        paceLabel: '> 6.7s/q',
        tone: 'bad',
        note: 'Drill fraction/decimal swaps (.25, .125) and missing-operand inversion first.',
      },
      {
        id: 'baseline',
        label: 'Baseline',
        minScore: 18,
        maxScore: 27,
        paceLabel: '4.4–6.7s/q',
        tone: 'warn',
        note: 'Solid fundamentals; practice near-squares and 2×2 splits to break 30.',
      },
      {
        id: 'ready',
        label: 'Interview Ready',
        minScore: 28,
        maxScore: 37,
        paceLabel: '3.2–4.4s/q',
        tone: 'good',
        note: 'Matches the 3.5–5s/q pace required for Optiver, IMC, and Flow Traders assessments.',
      },
      {
        id: 'strong',
        label: 'Strong',
        minScore: 38,
        maxScore: 47,
        paceLabel: '2.5–3.2s/q',
        tone: 'good',
        note: 'Fast non-integer fluency for live trading & market-making interviews.',
      },
      {
        id: 'elite',
        label: 'Elite',
        minScore: 48,
        maxScore: null,
        paceLabel: '< 2.5s/q',
        tone: 'good',
        note: 'Automatic shortcut recognition under clock pressure.',
      },
    ],
  },
};

export const COMPANY_BENCHMARKS: readonly CompanyBenchmark[] = [
  {
    id: 'optiver',
    company: 'Optiver',
    format: '80-in-8 OA (+1 / −1, no skipping)',
    classicTarget: 70,
    eightyIn8Pass: 55,
    eightyIn8Strong: 68,
    quantSprintTarget: 32,
    focus: 'Zero reckless guesses; percentages, fractions, decimals, and missing operands.',
  },
  {
    id: 'flow-traders',
    company: 'Flow Traders',
    format: 'Negative-marked trading arithmetic screen',
    classicTarget: 65,
    eightyIn8Pass: 58,
    eightyIn8Strong: null,
    quantSprintTarget: 32,
    focus: 'Discipline under negative marking and fast fraction-to-decimal conversion.',
  },
  {
    id: 'imc',
    company: 'IMC Trading',
    format: 'Number sequences, logic & probability OAs (no 80-in-8)',
    classicTarget: 60,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 30,
    focus: 'Arithmetic speed is only a fluency baseline; focus heavily on sequence & OA reasoning.',
  },
  {
    id: 'jane-street',
    company: 'Jane Street',
    format: 'Live EV, probability & market-making interviews (no speed OA)',
    classicTarget: 65,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 35,
    focus: 'Calculating aloud accurately while keeping working memory free for probability.',
  },
  {
    id: 'citadel',
    company: 'Citadel / Citadel Securities',
    format: 'Coding, probability & stats rounds (no speed OA)',
    classicTarget: 60,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 30,
    focus: 'Fluency pace reference only; screens center on probability, stats, and coding.',
  },
  {
    id: 'sig',
    company: 'SIG (Susquehanna)',
    format: 'Probability, poker & game-theory rounds (no speed OA)',
    classicTarget: 60,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 28,
    focus: 'Quick odds, expected value, and mental estimation without stalling.',
  },
  {
    id: 'akuna',
    company: 'Akuna Capital',
    format: 'Math, sequences & combinatorics OA (no 80-in-8)',
    classicTarget: 60,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 28,
    focus: 'Steady arithmetic pace paired with combinatorics and probability.',
  },
  {
    id: 'drw-hrt',
    company: 'DRW / HRT',
    format: 'Quant screen & live problem solving (no speed OA)',
    classicTarget: 60,
    eightyIn8Pass: null,
    eightyIn8Strong: null,
    quantSprintTarget: 30,
    focus: 'Clean foundational speed supporting deeper quantitative reasoning.',
  },
];

export function isDefaultClassicBounds(bounds: ClassicBounds): boolean {
  const opsEqual =
    bounds.ops.length === DEFAULT_CLASSIC_BOUNDS.ops.length &&
    DEFAULT_CLASSIC_BOUNDS.ops.every((op) => bounds.ops.includes(op));
  return (
    opsEqual &&
    bounds.addMinA === DEFAULT_CLASSIC_BOUNDS.addMinA &&
    bounds.addMaxA === DEFAULT_CLASSIC_BOUNDS.addMaxA &&
    bounds.addMinB === DEFAULT_CLASSIC_BOUNDS.addMinB &&
    bounds.addMaxB === DEFAULT_CLASSIC_BOUNDS.addMaxB &&
    bounds.mulMinA === DEFAULT_CLASSIC_BOUNDS.mulMinA &&
    bounds.mulMaxA === DEFAULT_CLASSIC_BOUNDS.mulMaxA &&
    bounds.mulMinB === DEFAULT_CLASSIC_BOUNDS.mulMinB &&
    bounds.mulMaxB === DEFAULT_CLASSIC_BOUNDS.mulMaxB
  );
}

export function findTierForScore(
  category: BenchmarkCategory,
  score: number,
): { tier: BenchmarkTier; nextTier: BenchmarkTier | null; pointsToNext: number } {
  const tiers = CATEGORY_BENCHMARKS[category].tiers;
  let matchIdx = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    const t = tiers[i]!;
    if (score >= t.minScore && (t.maxScore === null || score <= t.maxScore)) {
      matchIdx = i;
      break;
    }
    if (score >= t.minScore) {
      matchIdx = i;
    }
  }
  const tier = tiers[matchIdx]!;
  const nextTier = matchIdx < tiers.length - 1 ? (tiers[matchIdx + 1] ?? null) : null;
  const pointsToNext = nextTier ? Math.max(0, nextTier.minScore - score) : 0;
  return { tier, nextTier, pointsToNext };
}

export function isOfficialBenchmarkSession(session: SessionRecord): boolean {
  const mode = session.config.mode;
  if (mode === 'classic') {
    return (
      session.config.durationMs === 120_000 &&
      isDefaultClassicBounds(session.config.classicBounds)
    );
  }
  if (mode === 'quant_sprint') {
    return session.config.durationMs === 120_000;
  }
  if (mode === 'quant_80_in_8') {
    return (
      session.config.durationMs === 480_000 &&
      session.config.questionLimit === 80
    );
  }
  return false;
}

export function normalizeSessionScore(session: SessionRecord): NormalizedSessionScore | null {
  const mode = session.config.mode;
  if (mode !== 'classic' && mode !== 'quant_sprint' && mode !== 'quant_80_in_8') {
    return null;
  }
  const isOfficial = isOfficialBenchmarkSession(session);

  if (mode === 'quant_80_in_8') {
    return {
      category: 'quant_80_in_8',
      score: session.netScore,
      rawScore: session.netScore,
      isExtrapolated: false,
      isCustomBounds: false,
      isOfficial,
    };
  }

  const durationMs = session.config.durationMs;
  const isCustomBounds = mode === 'classic' && !isDefaultClassicBounds(session.config.classicBounds);
  if (durationMs === null || durationMs === 120_000 || durationMs <= 0) {
    return {
      category: mode,
      score: session.correctCount,
      rawScore: session.correctCount,
      isExtrapolated: false,
      isCustomBounds,
      isOfficial,
    };
  }

  return {
    category: mode,
    score: Math.round(session.correctCount * (120_000 / durationMs)),
    rawScore: session.correctCount,
    isExtrapolated: true,
    isCustomBounds,
    isOfficial,
  };
}

export function evaluateSessionBenchmark(session: SessionRecord): SessionBenchmarkEval | null {
  const norm = normalizeSessionScore(session);
  if (!norm) return null;

  const bench = CATEGORY_BENCHMARKS[norm.category];
  const { tier, nextTier, pointsToNext } = findTierForScore(norm.category, norm.score);
  const span = Math.max(1, bench.scaleMax - bench.scaleMin);
  const progressPct = Math.max(0, Math.min(100, ((norm.score - bench.scaleMin) / span) * 100));

  const headline = nextTier
    ? `${tier.label} \u2014 +${pointsToNext} ${bench.unit} to ${nextTier.label} (${nextTier.minScore}+)`
    : `${tier.label} \u2014 Top-tier pace`;

  return {
    category: norm.category,
    score: norm.score,
    rawScore: norm.rawScore,
    isExtrapolated: norm.isExtrapolated,
    isCustomBounds: norm.isCustomBounds,
    isOfficial: norm.isOfficial,
    tier,
    nextTier,
    pointsToNext,
    progressPct,
    headline,
  };
}

export function evaluateCompanyStatus(
  company: CompanyBenchmark,
  bestByCategory: Partial<Record<BenchmarkCategory, number>>,
): CompanyStatus {
  const classic = bestByCategory.classic;
  const eighty = bestByCategory.quant_80_in_8;
  const sprint = bestByCategory.quant_sprint;

  const checks: Array<{ ratio: number }> = [];
  if (classic !== undefined) {
    checks.push({ ratio: classic / company.classicTarget });
  }
  if (company.eightyIn8Pass !== null && eighty !== undefined) {
    checks.push({ ratio: eighty / company.eightyIn8Pass });
  }
  if (sprint !== undefined) {
    checks.push({ ratio: sprint / company.quantSprintTarget });
  }

  if (checks.length === 0) return 'untested';

  // If firm has an 80-in-8 screen and user attempted 80-in-8, weigh the weakest relevant check
  const minRatio = Math.min(...checks.map((c) => c.ratio));
  if (minRatio >= 1) return 'meets';
  if (minRatio >= 0.85) return 'close';
  return 'building';
}

export function buildSessionDiagnosis(
  session: SessionRecord,
  attempts: readonly AttemptRecord[],
  historicalAttempts?: readonly AttemptRecord[],
): SessionDiagnosis {
  if (attempts.length === 0) {
    return {
      summary: 'Complete a few problems to generate a session breakdown.',
      weakestTag: null,
      weakestLabel: null,
      nearMissCount: 0,
    };
  }

  if (session.correctCount === 0) {
    return {
      summary:
        'No solved questions recorded in this run. Try a shorter warm-up or Deliberate mode to build rhythm.',
      weakestTag: null,
      weakestLabel: null,
      nearMissCount: 0,
    };
  }

  const parPool =
    historicalAttempts && historicalAttempts.length >= 5 ? historicalAttempts : attempts;
  const hesitations = classifySessionHesitations(attempts, historicalAttempts);
  const nearMisses = attempts.filter((a) => hesitations.get(a.id)?.isHesitation);
  const excessByTag = new Map<PatternTag, { excessMs: number; count: number; totalMs: number }>();

  let recoverableMs = 0;
  for (const a of attempts) {
    const par = computePatternParMs(parPool, a.primaryTag) ?? (session.medianTotalMs > 0 ? session.medianTotalMs : null);
    const excess =
      !a.correct || a.timedOut
        ? Math.max(0, a.totalMs)
        : par !== null
          ? Math.max(0, a.totalMs - par)
          : 0;
    if (hesitations.get(a.id)?.isHesitation) {
      recoverableMs += excess;
    }
    const prev = excessByTag.get(a.primaryTag) ?? { excessMs: 0, count: 0, totalMs: 0 };
    excessByTag.set(a.primaryTag, {
      excessMs: prev.excessMs + excess,
      count: prev.count + 1,
      totalMs: prev.totalMs + a.totalMs,
    });
  }

  let weakestTag: PatternTag | null = null;
  let weakestExcess = -1;
  let weakestAvgMs = 0;

  for (const [tag, stat] of excessByTag.entries()) {
    const avg = stat.totalMs / stat.count;
    if (
      stat.excessMs > weakestExcess ||
      (stat.excessMs === weakestExcess && avg > weakestAvgMs)
    ) {
      weakestExcess = stat.excessMs;
      weakestTag = tag;
      weakestAvgMs = avg;
    }
  }

  const weakestLabel = weakestTag ? PATTERN_LABELS[weakestTag] : null;
  const parts: string[] = [];

  if (weakestLabel && weakestExcess >= 400) {
    parts.push(
      `Biggest time leak was ${weakestLabel} (+${(weakestExcess / 1000).toFixed(1)}s over target).`,
    );
  } else if (weakestLabel) {
    parts.push(`Slowest category was ${weakestLabel} (${formatSpeed(Math.round(weakestAvgMs))} avg).`);
  }

  if (nearMisses.length >= 2 || (nearMisses.length >= 1 && attempts.length <= 10)) {
    const estPts =
      session.medianTotalMs > 0 && recoverableMs >= 1500
        ? Math.floor(recoverableMs / session.medianTotalMs)
        : 0;
    const noun = nearMisses.length === 1 ? 'near-miss' : 'near-misses';
    if (estPts >= 1) {
      parts.push(
        `${nearMisses.length} ${noun} (hesitated, still right) cost +${(recoverableMs / 1000).toFixed(1)}s (~${estPts} ${estPts === 1 ? 'pt' : 'pts'} recoverable).`,
      );
    } else if (recoverableMs >= 500) {
      parts.push(
        `${nearMisses.length} ${noun} (hesitated, still right) cost +${(recoverableMs / 1000).toFixed(1)}s.`,
      );
    } else {
      parts.push(
        `${nearMisses.length} ${noun} (hesitated, still right) worth tightening under clock pressure.`,
      );
    }
  }

  const splitDenom = session.medianThinkMs + session.medianTypeMs;
  if (session.correctCount > 0 && splitDenom > 0) {
    const thinkPct = Math.round((session.medianThinkMs / splitDenom) * 100);
    const typePct = 100 - thinkPct;
    if (thinkPct >= 75) {
      parts.push('Most time went to solving rather than typing, so shortcut drills give the best return.');
    } else if (typePct >= 35) {
      parts.push('Typing and mid-entry edits took a noticeable share—slow down slightly to type cleanly in one pass.');
    }
  }

  if (session.fatigueSplits.length >= 2) {
    const first = session.fatigueSplits[0]!;
    const last = session.fatigueSplits[session.fatigueSplits.length - 1]!;
    if (first.solvesPerMin > 0 && last.count >= 2 && last.solvesPerMin <= first.solvesPerMin * 0.8) {
      const dropPct = Math.round((1 - last.solvesPerMin / first.solvesPerMin) * 100);
      parts.push(`Pace faded ${dropPct}% in the final stretch.`);
    }
  }

  return {
    summary: parts.join(' '),
    weakestTag,
    weakestLabel,
    nearMissCount: nearMisses.length,
  };
}

export function computeReadinessOverview(
  sessions: readonly SessionRecord[],
  attempts: readonly AttemptRecord[],
  topWeaknesses: readonly PatternSummary[],
): ReadinessOverview {
  const bestByCategory: Partial<Record<BenchmarkCategory, number>> = {};
  const categoryIds: readonly BenchmarkCategory[] = ['classic', 'quant_sprint', 'quant_80_in_8'];

  const categories: CategoryReadiness[] = categoryIds.map((cat) => {
    const bench = CATEGORY_BENCHMARKS[cat];
    const allForCat = sessions
      .filter((s) => s.config.mode === cat)
      .sort((a, b) => b.startedAt - a.startedAt);
    const official = allForCat.filter((s) => isOfficialBenchmarkSession(s));
    const unqualifiedCount = allForCat.length - official.length;
    const normalized = official
      .map((s) => normalizeSessionScore(s))
      .filter((n): n is NormalizedSessionScore => n !== null);

    if (normalized.length === 0) {
      return {
        category: cat,
        label: bench.label,
        shortLabel: bench.shortLabel,
        unit: bench.unit,
        sessionCount: 0,
        unqualifiedCount,
        bestScore: null,
        recentScore: null,
        bestTier: null,
        nextTier: null,
        pointsToNext: 0,
        targetLine: bench.targetLine,
        bestReference: bench.bestReference,
      };
    }

    const bestScore = Math.max(...normalized.map((n) => n.score));
    bestByCategory[cat] = bestScore;
    const recentSlice = normalized.slice(0, 5).map((n) => n.score);
    const recentScore = Math.round(median(recentSlice));
    const { tier, nextTier, pointsToNext } = findTierForScore(cat, bestScore);

    return {
      category: cat,
      label: bench.label,
      shortLabel: bench.shortLabel,
      unit: bench.unit,
      sessionCount: normalized.length,
      unqualifiedCount,
      bestScore,
      recentScore,
      bestTier: tier,
      nextTier,
      pointsToNext,
      targetLine: bench.targetLine,
      bestReference: bench.bestReference,
    };
  });

  const takeaways: string[] = [];
  const leakDetail = (item: PatternSummary): string => {
    if (item.medianMs <= 0) return 'unsolved / timed out';
    return item.parMs !== null
      ? `${formatSpeed(item.medianMs)} vs ${formatSpeed(item.parMs)} target`
      : `${formatSpeed(item.medianMs)} avg`;
  };
  const top = [...topWeaknesses]
    .filter((w) => w.count >= MIN_SAMPLES_FOR_STATS)
    .sort((a, b) => b.secondsLostPer120s - a.secondsLostPer120s)[0];
  if (top && top.secondsLostPer120s >= 0.4) {
    takeaways.push(
      `Your biggest leak is ${top.label} \u2014 it costs ~${top.secondsLostPer120s.toFixed(1)}s per 2-minute game (${leakDetail(top)}, ${top.count} attempts).`,
    );
  } else {
    const earlyTop = [...topWeaknesses]
      .filter((w) => w.count > 0 && w.count < MIN_SAMPLES_FOR_STATS)
      .sort((a, b) => b.secondsLostPer120s - a.secondsLostPer120s)[0];
    if (earlyTop && earlyTop.secondsLostPer120s >= 0.4) {
      const noun = earlyTop.count === 1 ? 'attempt' : 'attempts';
      takeaways.push(
        `Early signal (${earlyTop.count} ${noun}): ${earlyTop.label} is costing ~${earlyTop.secondsLostPer120s.toFixed(1)}s per 2-minute game (${leakDetail(earlyTop)}). Play a few more runs to confirm.`,
      );
    }
  }

  const solved = attempts.filter((a) => a.correct && !a.timedOut).slice(-120);
  if (solved.length >= 10) {
    const medThink = median(solved.map((a) => a.thinkMs));
    const medType = median(solved.map((a) => a.typeMs));
    const total = Math.max(1, medThink + medType);
    const thinkPct = Math.round((medThink / total) * 100);
    if (thinkPct >= 75) {
      takeaways.push(
        `${thinkPct}% of your time is spent thinking (${formatSpeed(Math.round(medThink))} vs ${formatSpeed(Math.round(medType))} typing). Mental shortcuts will raise your score fastest.`,
      );
    } else if (100 - thinkPct >= 35) {
      takeaways.push(
        `Typing and backspaces take ${100 - thinkPct}% of each solve. Aim for clean one-shot entries to recover easy seconds.`,
      );
    }
  }

  const highestErr = [...topWeaknesses]
    .filter((w) => w.count >= 5 && w.mistakeRate >= 0.15)
    .sort((a, b) => b.mistakeRate - a.mistakeRate)[0];
  if (highestErr) {
    takeaways.push(
      `${highestErr.label} has a ${Math.round(highestErr.mistakeRate * 100)}% mistake/correction rate — high cost under −1 scoring tests like 80-in-8.`,
    );
  }

  if (takeaways.length < 3) {
    const highestHes = [...topWeaknesses]
      .filter((w) => w.count >= 5 && w.hesitationRate >= 0.25)
      .sort((a, b) => b.hesitationRate - a.hesitationRate)[0];
    if (highestHes) {
      takeaways.push(
        `${highestHes.label} triggers near-misses ${Math.round(highestHes.hesitationRate * 100)}% of the time — drilling it converts hesitations into instant points.`,
      );
    }
  }

  return {
    categories,
    bestByCategory,
    takeaways: takeaways.slice(0, 3),
  };
}
