export interface Rational {
  readonly n: bigint;
  readonly d: bigint;
}

export interface SerializedRational {
  readonly n: string;
  readonly d: string;
}

export type Operation = 'add' | 'sub' | 'mul' | 'div';

export type GameMode =
  | 'classic'
  | 'quant_sprint'
  | 'quant_80_in_8'
  | 'adaptive_bandit'
  | 'pattern_drill'
  | 'replay_slowest';

export type DrillStyle = 'timed' | 'deliberate';

export type BanditPolicy = 'ucb1' | 'thompson';

export type QuestionKind =
  | 'standard'
  | 'missing_left'
  | 'missing_right'
  | 'fraction_op'
  | 'decimal_op';

export type PatternTag =
  | 'add:no_carry'
  | 'add:carry_10'
  | 'add:carry_100'
  | 'add:near_round'
  | 'sub:0borrow'
  | 'sub:1borrow'
  | 'sub:2borrow'
  | 'sub:cross_100'
  | 'sub:near_round'
  | 'mul:x2'
  | 'mul:x3'
  | 'mul:x4'
  | 'mul:x5'
  | 'mul:x6'
  | 'mul:x7'
  | 'mul:x8'
  | 'mul:x9'
  | 'mul:x10'
  | 'mul:x11'
  | 'mul:x12'
  | 'mul:teen_x_single'
  | 'mul:2x1_carry'
  | 'mul:2x2_general'
  | 'mul:2x2_near_sq'
  | 'mul:x5_or_x25'
  | 'div:by2'
  | 'div:by3'
  | 'div:by4'
  | 'div:by5'
  | 'div:by6'
  | 'div:by7'
  | 'div:by8'
  | 'div:by9'
  | 'div:by10'
  | 'div:by11'
  | 'div:by12'
  | 'div:1digit_q'
  | 'div:2digit_q'
  | 'div:3digit_num'
  | 'quant:decimal_quarter'
  | 'quant:decimal_eighth'
  | 'quant:decimal_1dp'
  | 'quant:decimal_2dp'
  | 'quant:fraction_friendly'
  | 'quant:missing_op'
  | 'quant:near_square'
  | 'quant:percent'
  | 'quant:place_value'
  | 'quant:square';

export interface ClassicBounds {
  readonly addMinA: number;
  readonly addMaxA: number;
  readonly addMinB: number;
  readonly addMaxB: number;
  readonly mulMinA: number;
  readonly mulMaxA: number;
  readonly mulMinB: number;
  readonly mulMaxB: number;
  readonly ops: readonly Operation[];
}

export const DEFAULT_CLASSIC_BOUNDS: ClassicBounds = {
  addMinA: 2,
  addMaxA: 100,
  addMinB: 2,
  addMaxB: 100,
  mulMinA: 2,
  mulMaxA: 12,
  mulMinB: 2,
  mulMaxB: 100,
  ops: ['add', 'sub', 'mul', 'div'],
};

export interface Question {
  readonly id: string;
  readonly canonicalKey: string;
  readonly mode: GameMode;
  readonly op: Operation;
  readonly kind: QuestionKind;
  /** Exact operands in the displayed equation; for missing-op, the non-missing value + result */
  readonly left: Rational;
  readonly right: Rational;
  /** Exact target value of the full equation result (equal to answer for standard questions) */
  readonly eqResult: Rational;
  /** Exact target value the user must enter */
  readonly answer: Rational;
  readonly integerOnly: boolean;
  readonly display: string;
  readonly acceptedForms: readonly string[];
  readonly choices?: readonly string[];
  readonly patternTags: readonly PatternTag[];
  readonly primaryTag: PatternTag;
}

export interface SerializedQuestion {
  readonly id: string;
  readonly canonicalKey: string;
  readonly mode: GameMode;
  readonly op: Operation;
  readonly kind: QuestionKind;
  readonly left: SerializedRational;
  readonly right: SerializedRational;
  readonly eqResult: SerializedRational;
  readonly answer: SerializedRational;
  readonly integerOnly: boolean;
  readonly display: string;
  readonly acceptedForms: readonly string[];
  readonly choices?: readonly string[];
  readonly patternTags: readonly PatternTag[];
  readonly primaryTag: PatternTag;
}

export interface AttemptRecord {
  readonly id: string;
  readonly sessionId: string;
  readonly index: number;
  readonly timestamp: number;
  readonly mode: GameMode;
  readonly op: Operation;
  readonly kind: QuestionKind;
  readonly display: string;
  readonly canonicalKey: string;
  readonly left: SerializedRational;
  readonly right: SerializedRational;
  readonly eqResult: SerializedRational;
  readonly answer: SerializedRational;
  readonly integerOnly: boolean;
  readonly acceptedForms: readonly string[];
  readonly patternTags: readonly PatternTag[];
  readonly primaryTag: PatternTag;
  readonly elapsedInSessionMs: number;
  readonly totalMs: number;
  readonly thinkMs: number;
  readonly typeMs: number;
  readonly wrongAttempts: readonly string[];
  readonly submitted?: string;
  readonly correct: boolean;
  readonly timedOut: boolean;
  readonly stalled: boolean;
  readonly hintUsed: boolean;
  readonly backspaceCount: number;
}

export interface SessionConfig {
  readonly mode: GameMode;
  readonly durationMs: number | null; // null for untimed deliberate mode
  readonly questionLimit: number | null; // 80 for 80-in-8, 20 for replay_slowest
  readonly drillStyle: DrillStyle;
  readonly targetPattern: PatternTag | null;
  readonly banditPolicy: BanditPolicy;
  readonly choiceMode: boolean; // optional 4-choice for 80-in-8
  readonly classicBounds: ClassicBounds;
}

export interface FatigueBucket {
  readonly startSec: number;
  readonly endSec: number;
  readonly count: number;
  readonly correctCount: number;
  readonly solvesPerMin: number;
  readonly medianTotalMs: number;
  readonly medianThinkMs: number;
  readonly errorRate: number;
  readonly stallCount: number;
}

export interface SessionRecord {
  readonly id: string;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly config: SessionConfig;
  readonly totalQuestions: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly netScore: number; // equals correctCount normally, correct - wrong for 80-in-8
  readonly medianTotalMs: number;
  readonly meanTotalMs: number;
  readonly medianThinkMs: number;
  readonly medianTypeMs: number;
  readonly stallCount: number;
  readonly accuracy: number;
  readonly fatigueSplits: readonly FatigueBucket[];
}

export type HesitationReason = 'wrong_try' | 'backspaced' | 'slow_start' | 'stalled';

export interface HesitationInfo {
  readonly isHesitation: boolean;
  readonly reasons: readonly HesitationReason[];
  readonly primaryReason: HesitationReason | null;
  readonly label: string | null;
  readonly thinkBaselineMs: number | null;
}

export interface PatternSummary {
  readonly tag: PatternTag;
  readonly label: string;
  readonly op: Operation;
  readonly count: number;
  readonly windowCount: number;
  readonly medianMs: number;
  readonly parMs: number | null;
  readonly mistakeRate: number;
  readonly stallRate: number;
  readonly hesitationRate: number;
  readonly expectedFreqPer120s: number;
  readonly secondsLostPer120s: number;
  readonly banditScore: number;
  readonly banditShare: number; // 0..100
  readonly lastPracticedAt: number | null;
  readonly daysSinceLast: number | null;
  readonly retrievability: number | null;
  readonly retentionDue: boolean;
}

export interface PreferencesMap {
  theme: 'light' | 'dark';
  starredMethods: Record<string, string>; // patternKey -> methodId
  classicBounds: ClassicBounds;
  durationSec: number;
  banditPolicy: BanditPolicy;
  choiceMode80: boolean;
}

export const DEFAULT_PREFERENCES: PreferencesMap = {
  theme: 'light',
  starredMethods: {},
  classicBounds: DEFAULT_CLASSIC_BOUNDS,
  durationSec: 120,
  banditPolicy: 'ucb1',
  choiceMode80: true,
};
