import {
  classifyHesitation,
  computePatternParMs,
  computeThinkBaselineMs,
  median,
} from './analytics';
import {
  DEFAULT_BANDIT_ARMS,
  PATTERN_LABELS,
  getPatternOp,
} from './classifier';
import {
  BANDIT_WINDOW_SIZE,
  HESITATION_PENALTY_SEC,
  MISTAKE_PENALTY_SEC,
  RETENTION_BASE_HALF_LIFE_DAYS,
  RETENTION_BOOST_WEIGHT,
  RETENTION_DUE_THRESHOLD,
  RETENTION_MAX_HALF_LIFE_DAYS,
  STALL_PENALTY_SEC,
  UCB_EXPLORATION_C,
} from './config';
import type { Rng } from './rng';
import type {
  AttemptRecord,
  BanditPolicy,
  PatternSummary,
  PatternTag,
} from './types';

export { BANDIT_WINDOW_SIZE };

export interface ArmStats {
  readonly tag: PatternTag;
  readonly totalCount: number;
  readonly windowAttempts: readonly AttemptRecord[];
  readonly medianMs: number;
  readonly parMs: number | null;
  readonly mistakeRate: number;
  readonly stallRate: number;
  readonly hesitationRate: number;
  readonly expectedFreqPer120s: number;
  readonly secondsLostPer120s: number;
  readonly meanReward: number;
  readonly variance: number;
  readonly lastPracticedAt: number | null;
  readonly daysSinceLast: number | null;
  readonly retrievability: number | null;
  readonly retentionBoost: number;
  readonly retentionDue: boolean;
  readonly ucbScore: number;
}

const MS_PER_DAY = 86_400_000;

/**
 * Computes non-stationary per-pattern bandit arm statistics dynamically from `attempts`.
 * Zero fabricated priors or duplicated storage: deleting/importing attempts updates every arm.
 * Pass `nowMs` from the caller to keep the engine pure (no Date.now() inside src/engine/).
 */
export function computeBanditArms(
  attempts: readonly AttemptRecord[],
  arms: readonly PatternTag[] = DEFAULT_BANDIT_ARMS,
  sessionCount = 1,
  totalDurationMs?: number,
  nowMs?: number,
): ArmStats[] {
  const byTag = new Map<PatternTag, AttemptRecord[]>();
  for (const tag of arms) {
    byTag.set(tag, []);
  }
  let maxAttemptTs = 0;
  for (const a of attempts) {
    if (a.timestamp > maxAttemptTs) maxAttemptTs = a.timestamp;
    const bucket = byTag.get(a.primaryTag);
    if (bucket) {
      bucket.push(a);
    }
  }
  const refNowMs = nowMs !== undefined ? nowMs : maxAttemptTs;

  const effective120sGames =
    totalDurationMs !== undefined && totalDurationMs > 0
      ? Math.max(0.25, totalDurationMs / 120_000)
      : Math.max(1, sessionCount);

  let totalWindowPulls = 0;
  const precomputed = arms.map((tag) => {
    const allForTag = byTag.get(tag) ?? [];
    // Sort newest first and slice strictly to the sliding window so mastered patterns decay
    const sorted = [...allForTag].sort((a, b) => b.timestamp - a.timestamp);
    const windowAttempts = sorted.slice(0, BANDIT_WINDOW_SIZE);
    totalWindowPulls += windowAttempts.length;

    const parMs = allForTag.length > 0 ? computePatternParMs(attempts, tag) : null;
    const thinkBaselineMs =
      allForTag.length > 0
        ? computeThinkBaselineMs(attempts, { primaryTag: tag, op: getPatternOp(tag) })
        : null;
    const solved = windowAttempts.filter((a) => a.correct && !a.timedOut);
    const unsolved = windowAttempts.filter((a) => !a.correct || a.timedOut);
    const medMs = solved.length > 0 ? Math.round(median(solved.map((a) => a.totalMs))) : 0;
    const mistakeCount = windowAttempts.filter(
      (a) => !a.correct || a.timedOut || a.wrongAttempts.length > 0,
    ).length;
    const stallCount = windowAttempts.filter((a) => a.stalled).length;
    const mistakeRate = windowAttempts.length > 0 ? mistakeCount / windowAttempts.length : 0;
    const stallRate = windowAttempts.length > 0 ? stallCount / windowAttempts.length : 0;

    let hesitationCount = 0;
    let hesitationOnlyCount = 0;

    // Strictly empirical frequency normalized per 120s game
    const expectedFreqPer120s =
      allForTag.length > 0 ? Number((allForTag.length / effective120sGames).toFixed(2)) : 0;

    const solvedExcessSecPerQ =
      parMs !== null && solved.length > 0 ? Math.max(0, (medMs - parMs) / 1000) : 0;
    const unsolvedLostSec = unsolved.reduce(
      (acc, a) => acc + Math.max(0, a.totalMs) / 1000,
      0,
    );
    const avgLostSecPerQ =
      windowAttempts.length > 0
        ? (solved.length * solvedExcessSecPerQ + unsolvedLostSec) / windowAttempts.length
        : 0;
    const secondsLostPer120s = Number((expectedFreqPer120s * avgLostSecPerQ).toFixed(2));

    // Per-attempt reward: excess seconds above personal par (full time if unsolved/timed out) + penalties
    const rewards = windowAttempts.map((a) => {
      const h = classifyHesitation(a, thinkBaselineMs);
      if (h.isHesitation) hesitationCount += 1;
      const excess =
        !a.correct || a.timedOut
          ? Math.max(0, a.totalMs / 1000)
          : parMs !== null
            ? Math.max(0, (a.totalMs - parMs) / 1000)
            : 0;
      const errPen =
        !a.correct || a.timedOut || a.wrongAttempts.length > 0 ? MISTAKE_PENALTY_SEC : 0;
      const stallPen = a.stalled ? STALL_PENALTY_SEC : 0;
      const hesOnly = errPen === 0 && stallPen === 0 && h.isHesitation;
      if (hesOnly) hesitationOnlyCount += 1;
      const hesPen = hesOnly ? HESITATION_PENALTY_SEC : 0;
      return excess + errPen + stallPen + hesPen;
    });

    const hesitationRate =
      windowAttempts.length > 0 ? hesitationCount / windowAttempts.length : 0;
    const hesitationOnlyRate =
      windowAttempts.length > 0 ? hesitationOnlyCount / windowAttempts.length : 0;

    // Zero biased cold-start prior: textbook UCB1/Thompson exploration handles unpulled arms
    const meanReward =
      rewards.length > 0 ? rewards.reduce((acc, r) => acc + r, 0) / rewards.length : 0;
    const variance =
      rewards.length > 1
        ? rewards.reduce((acc, r) => acc + (r - meanReward) * (r - meanReward), 0) /
          (rewards.length - 1)
        : 1.0;

    // Cross-day retention decay (exponential forgetting curve over days since last attempt)
    let lastPracticedAt: number | null = null;
    let daysSinceLast: number | null = null;
    let retrievability: number | null = null;
    let retentionBoost = 0;
    let retentionDue = false;
    if (windowAttempts.length > 0) {
      lastPracticedAt = windowAttempts[0]!.timestamp;
      const rawDays = Math.max(0, (refNowMs - lastPracticedAt) / MS_PER_DAY);
      const cleanliness = Math.max(
        0,
        1 - mistakeRate * 2 - stallRate - hesitationOnlyRate * 0.5,
      );
      const exposure = Math.min(1, windowAttempts.length / BANDIT_WINDOW_SIZE);
      const stabilityDays =
        RETENTION_BASE_HALF_LIFE_DAYS +
        (RETENTION_MAX_HALF_LIFE_DAYS - RETENTION_BASE_HALF_LIFE_DAYS) * cleanliness * exposure;
      const rawR = Math.exp(-Math.LN2 * (rawDays / stabilityDays));
      daysSinceLast = Number(rawDays.toFixed(1));
      retrievability = Number(rawR.toFixed(2));
      retentionBoost = RETENTION_BOOST_WEIGHT * (1 - rawR);
      retentionDue = rawR < RETENTION_DUE_THRESHOLD;
    }

    return {
      tag,
      totalCount: allForTag.length,
      windowAttempts,
      medianMs: medMs,
      parMs,
      mistakeRate,
      stallRate,
      hesitationRate,
      expectedFreqPer120s,
      secondsLostPer120s,
      meanReward,
      variance,
      lastPracticedAt,
      daysSinceLast,
      retrievability,
      retentionBoost,
      retentionDue,
    };
  });

  const logTotal = Math.log(Math.max(2, totalWindowPulls + 1));

  return precomputed.map((arm) => {
    const n = arm.windowAttempts.length;
    const bonus = UCB_EXPLORATION_C * Math.sqrt(logTotal / (n + 0.5));
    const ucbScore = arm.meanReward + arm.retentionBoost + bonus;
    return {
      ...arm,
      ucbScore,
    };
  });
}

export function selectBanditArm(
  attempts: readonly AttemptRecord[],
  policy: BanditPolicy,
  rng: Rng,
  arms: readonly PatternTag[] = DEFAULT_BANDIT_ARMS,
  sessionCount = 1,
  totalDurationMs?: number,
  nowMs?: number,
): PatternTag {
  const stats = computeBanditArms(attempts, arms, sessionCount, totalDurationMs, nowMs);
  if (stats.length === 0) {
    throw new Error('Cannot select bandit arm from an empty list');
  }

  let best = stats[0]!;
  let bestScore = -Infinity;

  for (const arm of stats) {
    let score: number;
    if (policy === 'ucb1') {
      score = arm.ucbScore + rng.next() * 1e-6;
    } else {
      // Thompson Sampling over Normal posterior of expected seconds-saved reward + retention boost
      const n = arm.windowAttempts.length;
      const stdErr = Math.sqrt((arm.variance + 0.15) / (n + 1));
      score = arm.meanReward + arm.retentionBoost + stdErr * rng.normal();
    }
    if (score > bestScore) {
      bestScore = score;
      best = arm;
    }
  }
  return best.tag;
}

export function buildPatternSummaries(
  attempts: readonly AttemptRecord[],
  policy: BanditPolicy,
  sessionCount: number,
  arms: readonly PatternTag[] = DEFAULT_BANDIT_ARMS,
  totalDurationMs?: number,
  nowMs?: number,
): PatternSummary[] {
  const stats = computeBanditArms(attempts, arms, sessionCount, totalDurationMs, nowMs);
  const rawWeights = stats.map((s) =>
    Math.max(
      0.01,
      policy === 'ucb1'
        ? s.ucbScore
        : s.meanReward + s.retentionBoost + Math.sqrt((s.variance + 0.15) / (s.windowAttempts.length + 1)) * 0.5,
    ),
  );
  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0);

  return stats
    .map((s, idx) => {
      const score = rawWeights[idx] ?? 0;
      const share = weightSum > 0 ? (score / weightSum) * 100 : 0;
      return {
        tag: s.tag,
        label: PATTERN_LABELS[s.tag],
        op: getPatternOp(s.tag),
        count: s.totalCount,
        windowCount: s.windowAttempts.length,
        medianMs: s.medianMs,
        parMs: s.parMs,
        mistakeRate: s.mistakeRate,
        stallRate: s.stallRate,
        hesitationRate: s.hesitationRate,
        expectedFreqPer120s: s.expectedFreqPer120s,
        secondsLostPer120s: s.secondsLostPer120s,
        banditScore: Number(score.toFixed(3)),
        banditShare: Number(share.toFixed(1)),
        lastPracticedAt: s.lastPracticedAt,
        daysSinceLast: s.daysSinceLast,
        retrievability: s.retrievability,
        retentionDue: s.retentionDue,
      };
    })
    .sort((a, b) => {
      if (b.secondsLostPer120s !== a.secondsLostPer120s) {
        return b.secondsLostPer120s - a.secondsLostPer120s;
      }
      if (a.retentionDue !== b.retentionDue) {
        return a.retentionDue ? -1 : 1;
      }
      return b.banditScore - a.banditScore;
    });
}
