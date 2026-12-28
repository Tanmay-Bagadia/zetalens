import {
  computePatternParMs,
  getBaselineParMs,
  median,
} from './analytics';
import {
  DEFAULT_BANDIT_ARMS,
  PATTERN_LABELS,
  getPatternOp,
} from './classifier';
import type { Rng } from './rng';
import type {
  AttemptRecord,
  BanditPolicy,
  PatternSummary,
  PatternTag,
} from './types';

/** Non-stationary sliding window size per pattern arm over the single source of truth (`attempts`). */
export const BANDIT_WINDOW_SIZE = 30;
const MISTAKE_PENALTY_SEC = 1.2;
const STALL_PENALTY_SEC = 0.5;
const UCB_EXPLORATION_C = 0.45;
const TYPICAL_PROBLEMS_PER_120S = 55;

export interface ArmStats {
  readonly tag: PatternTag;
  readonly totalCount: number;
  readonly windowAttempts: readonly AttemptRecord[];
  readonly medianMs: number;
  readonly parMs: number;
  readonly mistakeRate: number;
  readonly stallRate: number;
  readonly expectedFreqPer120s: number;
  readonly secondsLostPer120s: number;
  readonly meanReward: number;
  readonly variance: number;
  readonly ucbScore: number;
}

function getPriorWeight(tag: PatternTag): number {
  if (tag.startsWith('add:') || tag.startsWith('sub:')) return 1 / 12;
  if (tag.startsWith('mul:x')) return 1 / 24;
  if (tag.startsWith('div:by')) return 1 / 24;
  return 1 / 22;
}

/**
 * Computes non-stationary per-pattern bandit arm statistics dynamically from `attempts`.
 * Zero duplicated storage: deleting or importing attempts immediately updates every arm.
 */
export function computeBanditArms(
  attempts: readonly AttemptRecord[],
  arms: readonly PatternTag[] = DEFAULT_BANDIT_ARMS,
  sessionCount = 1,
  totalDurationMs?: number,
): ArmStats[] {
  const byTag = new Map<PatternTag, AttemptRecord[]>();
  for (const tag of arms) {
    byTag.set(tag, []);
  }
  for (const a of attempts) {
    const bucket = byTag.get(a.primaryTag);
    if (bucket) {
      bucket.push(a);
    }
  }

  // Determine empirical total attempts for frequency smoothing
  const totalEmpirical = attempts.length;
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

    const parMs =
      allForTag.length > 0 ? computePatternParMs(attempts, tag) : getBaselineParMs(tag);
    const solved = windowAttempts.filter((a) => a.correct && !a.timedOut);
    const medMs = solved.length > 0 ? Math.round(median(solved.map((a) => a.totalMs))) : parMs;
    const mistakeCount = windowAttempts.filter(
      (a) => !a.correct || a.timedOut || a.wrongAttempts.length > 0,
    ).length;
    const stallCount = windowAttempts.filter((a) => a.stalled).length;
    const mistakeRate = windowAttempts.length > 0 ? mistakeCount / windowAttempts.length : 0;
    const stallRate = windowAttempts.length > 0 ? stallCount / windowAttempts.length : 0;

    // Smoothed expected frequency per 120s game (normalized by actual duration when supplied)
    const empFreqPer120s =
      totalEmpirical >= 20
        ? allForTag.length / effective120sGames
        : getPriorWeight(tag) * TYPICAL_PROBLEMS_PER_120S;
    const expectedFreqPer120s =
      totalEmpirical >= 20
        ? Number((empFreqPer120s * 0.8 + getPriorWeight(tag) * TYPICAL_PROBLEMS_PER_120S * 0.2).toFixed(2))
        : Number((getPriorWeight(tag) * TYPICAL_PROBLEMS_PER_120S).toFixed(2));

    const excessSecPerQ = Math.max(0, (medMs - parMs) / 1000);
    const secondsLostPer120s = Number((expectedFreqPer120s * excessSecPerQ).toFixed(2));

    // Per-attempt reward: seconds saved potential (excess latency + mistake/stall penalty)
    const rewards = windowAttempts.map((a) => {
      const excess = Math.max(0, (a.totalMs - parMs) / 1000);
      const errPen = !a.correct || a.timedOut || a.wrongAttempts.length > 0 ? MISTAKE_PENALTY_SEC : 0;
      const stallPen = a.stalled ? STALL_PENALTY_SEC : 0;
      return excess + errPen + stallPen;
    });

    const meanReward =
      rewards.length > 0
        ? rewards.reduce((acc, r) => acc + r, 0) / rewards.length
        : 0.45; // mild prior for under-sampled exploration
    const variance =
      rewards.length > 1
        ? rewards.reduce((acc, r) => acc + (r - meanReward) * (r - meanReward), 0) /
          (rewards.length - 1)
        : 0.6;

    return {
      tag,
      totalCount: allForTag.length,
      windowAttempts,
      medianMs: medMs,
      parMs,
      mistakeRate,
      stallRate,
      expectedFreqPer120s,
      secondsLostPer120s,
      meanReward,
      variance,
    };
  });

  const logTotal = Math.log(Math.max(2, totalWindowPulls + 1));

  return precomputed.map((arm) => {
    const n = arm.windowAttempts.length;
    const bonus = UCB_EXPLORATION_C * Math.sqrt(logTotal / (n + 0.5));
    const ucbScore = arm.meanReward + bonus;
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
): PatternTag {
  const stats = computeBanditArms(attempts, arms, sessionCount, totalDurationMs);
  if (stats.length === 0) {
    throw new Error('Cannot select bandit arm from an empty list');
  }

  let best = stats[0]!;
  let bestScore = -Infinity;

  for (const arm of stats) {
    let score: number;
    if (policy === 'ucb1') {
      // Tiny tie-breaker noise only when scores are identical
      score = arm.ucbScore + rng.next() * 1e-6;
    } else {
      // Thompson Sampling over Normal posterior of expected seconds-saved reward
      const n = arm.windowAttempts.length;
      const stdErr = Math.sqrt((arm.variance + 0.15) / (n + 1));
      score = arm.meanReward + stdErr * rng.normal();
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
): PatternSummary[] {
  const stats = computeBanditArms(attempts, arms, sessionCount, totalDurationMs);
  const rawWeights = stats.map((s) =>
    Math.max(0.01, policy === 'ucb1' ? s.ucbScore : s.meanReward + Math.sqrt((s.variance + 0.15) / (s.windowAttempts.length + 1)) * 0.5),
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
        expectedFreqPer120s: s.expectedFreqPer120s,
        secondsLostPer120s: s.secondsLostPer120s,
        banditScore: Number(score.toFixed(3)),
        banditShare: Number(share.toFixed(1)),
      };
    })
    .sort((a, b) => {
      if (b.secondsLostPer120s !== a.secondsLostPer120s) {
        return b.secondsLostPer120s - a.secondsLostPer120s;
      }
      return b.banditScore - a.banditScore;
    });
}
