/**
 * Centralized statistical and algorithmic parameters for ZetaLens.
 * Pure TypeScript — zero React, DOM, or wall-clock imports.
 */

/** Minimum clean solves required before computing personal empirical stats. */
export const MIN_SAMPLES_FOR_STATS = 5;

/** Personal par target percentile (P25 of clean solves). */
export const PAR_PERCENTILE = 0.25;

/** Rolling lookback window of clean solves used for personal par. */
export const PAR_LOOKBACK = 50;

/** Minimum floor (ms) for computed personal par to guard against accidental instant inputs. */
export const MIN_PAR_FLOOR_MS = 250;

/** Multiplicative threshold above personal median that flags a stall. */
export const STALL_MEDIAN_MULTIPLIER = 1.8;

/** Hesitation (near-miss) detection thresholds for correct solves. */
export const HESITATION_THINK_MULTIPLIER = 1.6;
export const HESITATION_MIN_THINK_MS = 1200;
export const HESITATION_MIN_THINK_EXCESS_MS = 400;

/** Fatigue split bin size and trailing sliver merge threshold. */
export const FATIGUE_BUCKET_SEC = 30;
export const FATIGUE_SLIVER_MS = 5000;

/** Non-stationary bandit parameters (sliding window per pattern arm). */
export const BANDIT_WINDOW_SIZE = 30;
export const UCB_EXPLORATION_C = 1.0;
export const MISTAKE_PENALTY_SEC = 1.2;
export const STALL_PENALTY_SEC = 0.5;
export const HESITATION_PENALTY_SEC = 0.35;

/** Cross-day retention decay parameters (exponential forgetting curve over days). */
export const RETENTION_BASE_HALF_LIFE_DAYS = 4;
export const RETENTION_MAX_HALF_LIFE_DAYS = 14;
export const RETENTION_BOOST_WEIGHT = 1.1;
export const RETENTION_DUE_THRESHOLD = 0.75;

/** Anti-repeat cooldown ring buffer parameters. */
export const COOLDOWN_SIZE = 8;
export const MAX_GEN_RETRIES = 40;

/** Relative ratio thresholds (cell median / personal target) for heatmap shading. */
export const HEATMAP_RATIO = {
  goodMax: 0.95,
  neutralMax: 1.15,
  warnMax: 1.4,
  badMidMax: 1.75,
  mistakeMid: 0.15,
  mistakeHigh: 0.25,
} as const;
