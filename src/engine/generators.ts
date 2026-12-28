import { classifyQuestion, countBorrows, countCarries } from './classifier';
import { COOLDOWN_SIZE, MAX_GEN_RETRIES } from './config';
import {
  abs,
  add,
  decimalPlaces,
  div,
  eq,
  formatCanonical,
  formatDisplay,
  fromFraction,
  fromInt,
  getAcceptedForms,
  isInteger,
  isTerminatingDecimal,
  mul,
  pow10,
  sub,
  toSafeInt,
} from './rational';
import type { Rng } from './rng';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type ClassicBounds,
  type GameMode,
  type Operation,
  type PatternTag,
  type Question,
  type QuestionKind,
  type Rational,
} from './types';

export { COOLDOWN_SIZE, MAX_GEN_RETRIES };

const OP_SYMBOL: Record<Operation, string> = {
  add: '+',
  sub: '\u2212',
  mul: '\u00d7',
  div: '\u00f7',
};

let seqCounter = 0;
function nextQuestionId(prefix: string): string {
  seqCounter += 1;
  return `${prefix}-${seqCounter}`;
}

export function resetQuestionIdCounter(): void {
  seqCounter = 0;
}

export function makeCooldownBuffer(maxSize = COOLDOWN_SIZE): {
  keys: string[];
  maxSize: number;
} {
  return { keys: [], maxSize };
}

export type CooldownBuffer = ReturnType<typeof makeCooldownBuffer>;

export function pushCooldown(buffer: CooldownBuffer, key: string): CooldownBuffer {
  const next = [...buffer.keys, key];
  if (next.length > buffer.maxSize) {
    next.splice(0, next.length - buffer.maxSize);
  }
  return { keys: next, maxSize: buffer.maxSize };
}

export function isCoolingDown(buffer: CooldownBuffer, key: string): boolean {
  return buffer.keys.includes(key);
}

function makeCanonicalKey(op: Operation, kind: QuestionKind, left: Rational, right: Rational, eqResult: Rational): string {
  return `${op}|${kind}|${left.n}/${left.d}|${right.n}/${right.d}|${eqResult.n}/${eqResult.d}`;
}

function buildQuestion(params: {
  mode: GameMode;
  op: Operation;
  kind: QuestionKind;
  left: Rational;
  right: Rational;
  eqResult: Rational;
  answer: Rational;
  integerOnly: boolean;
  preferFraction?: boolean;
  display?: string;
  withChoices?: boolean;
  rng?: Rng;
  forcePrimaryTag?: PatternTag;
}): Question {
  const preferFraction = params.preferFraction ?? false;
  const sym = OP_SYMBOL[params.op];
  const display =
    params.display ??
    (params.kind === 'missing_left'
      ? `? ${sym} ${formatDisplay(params.right, preferFraction)} = ${formatDisplay(params.eqResult, preferFraction)}`
      : params.kind === 'missing_right'
        ? `${formatDisplay(params.left, preferFraction)} ${sym} ? = ${formatDisplay(params.eqResult, preferFraction)}`
        : `${formatDisplay(params.left, preferFraction)} ${sym} ${formatDisplay(params.right, preferFraction)}`);

  const canonicalKey = makeCanonicalKey(params.op, params.kind, params.left, params.right, params.eqResult);
  const classified = classifyQuestion({
    op: params.op,
    kind: params.kind,
    left: params.left,
    right: params.right,
    eqResult: params.eqResult,
    answer: params.answer,
  });

  const tags = new Set<PatternTag>(classified.patternTags);
  if (params.forcePrimaryTag) tags.add(params.forcePrimaryTag);

  const acceptedForms = getAcceptedForms(params.answer, params.integerOnly, preferFraction);
  const choices =
    params.withChoices && params.rng
      ? buildChoices({
          op: params.op,
          kind: params.kind,
          left: params.left,
          right: params.right,
          answer: params.answer,
          integerOnly: params.integerOnly,
          preferFraction,
          rng: params.rng,
        })
      : undefined;

  return {
    id: nextQuestionId(params.mode),
    canonicalKey,
    mode: params.mode,
    op: params.op,
    kind: params.kind,
    left: params.left,
    right: params.right,
    eqResult: params.eqResult,
    answer: params.answer,
    integerOnly: params.integerOnly,
    display,
    acceptedForms,
    ...(choices ? { choices } : {}),
    patternTags: [...tags],
    primaryTag: params.forcePrimaryTag ?? classified.primaryTag,
  };
}

export function buildChoices(params: {
  op: Operation;
  kind: QuestionKind;
  left: Rational;
  right: Rational;
  answer: Rational;
  integerOnly: boolean;
  preferFraction: boolean;
  rng: Rng;
}): string[] {
  const { op, left, right, answer, integerOnly, preferFraction, rng } = params;
  const candidates: Rational[] = [answer];
  const ansAbs = abs(answer);
  const ansInt = toSafeInt(answer);
  const ansIsInt = answer.d === 1n && ansInt !== null;
  const ansAbsInt = ansInt !== null ? Math.abs(ansInt) : toSafeInt(ansAbs);
  const isPositive = answer.n > 0n;

  let offsets: Rational[];
  if (ansIsInt) {
    if (integerOnly && op === 'mul') {
      // Strictly preserve parity & units digit using magnitude-bounded multiples of 10
      const baseMulOffsets: number[] = [10, -10, 20, -20, 30, -30, 40, -40];
      const small = Math.min(
        Math.abs(toSafeInt(left) ?? 0),
        Math.abs(toSafeInt(right) ?? 0),
      );
      const maxSmallStep = Math.max(40, Math.floor(Math.abs(ansInt) * 0.35));
      if (
        small >= 2 &&
        small <= 9 &&
        small * 10 <= maxSmallStep &&
        !baseMulOffsets.includes(small * 10)
      ) {
        baseMulOffsets.push(small * 10, -small * 10);
      }
      if (Math.abs(ansInt) >= 300) {
        baseMulOffsets.push(100, -100);
      }
      if (Math.abs(ansInt) >= 800) {
        baseMulOffsets.push(200, -200);
      }
      if (Math.abs(ansInt) >= 500) {
        baseMulOffsets.push(50, -50);
      }
      offsets = baseMulOffsets.map((v) => fromInt(v));
    } else if (!integerOnly) {
      // Integer result from decimal, fraction, or percent op (e.g. 4/5 * 110 = 88, 0.25 * 20 = 5)
      if (op === 'mul') {
        // Preserve even/odd parity so attentive candidates can't eliminate choices by parity alone
        if (Math.abs(ansInt) < 20) {
          offsets = [2, -2, 4, -4, 6, -6, 8, -8, 10, -10].map((v) => fromInt(v));
        } else {
          offsets = [
            2,
            -2,
            4,
            -4,
            6,
            -6,
            10,
            -10,
            ...(Math.abs(ansInt) >= 60 ? [20, -20] : []),
          ].map((v) => fromInt(v));
        }
      } else if (Math.abs(ansInt) <= 4) {
        offsets = [1, -1, 2, -2, 3, -3].map((v) => fromInt(v));
      } else if (Math.abs(ansInt) < 20) {
        offsets = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((v) => fromInt(v));
      } else {
        offsets = [
          1,
          -1,
          2,
          -2,
          4,
          -4,
          10,
          -10,
          ...(Math.abs(ansInt) >= 60 ? [20, -20] : []),
        ].map((v) => fromInt(v));
      }
    } else if (op === 'add' || op === 'sub') {
      offsets = [
        10,
        -10,
        20,
        -20,
        2,
        -2,
        ...(Math.abs(ansInt) >= 200 ? [100, -100] : []),
        4,
        -4,
        30,
        -30,
        1,
        -1,
      ].map((v) => fromInt(v));
    } else {
      // Division: realistic quotient slips
      const evenLarge = Math.abs(ansInt) >= 10 && ansInt % 2 === 0;
      offsets = (
        evenLarge
          ? [2, -2, 4, -4, 10, -10, 20, -20, 6, -6, 1, -1]
          : [1, -1, 2, -2, 10, -10, 5, -5, 3, -3, 4, -4]
      ).map((v) => fromInt(v));
    }
  } else if (preferFraction) {
    const d = answer.d > 1n ? answer.d : 2n;
    const dNum = Number(d > 48n ? 4n : d);
    offsets = [
      fromFraction(1, dNum),
      fromFraction(-1, dNum),
      fromFraction(2, dNum),
      fromFraction(-2, dNum),
      fromFraction(3, dNum),
      fromFraction(-3, dNum),
      fromFraction(1, dNum * 2),
      fromFraction(-1, dNum * 2),
      fromInt(1),
      fromInt(-1),
      fromFraction(1, 2),
      fromFraction(-1, 2),
    ];
  } else {
    const dp = decimalPlaces(answer) ?? 1;
    if (dp === 0) {
      const large = ansAbsInt !== null && ansAbsInt >= 30;
      offsets = (large ? [1, -1, 2, -2, 10, -10, 20, -20] : [1, -1, 2, -2, 3, -3, 4, -4]).map((v) =>
        fromInt(v),
      );
    } else if (answer.d === 2n) {
      // Preserve .5 tenths digit strictly; avoid wild -10 swings on small values
      const large = cmpSmallInt(ansAbs, 25);
      offsets = (large ? [1, -1, 2, -2, 3, -3, 10, -10] : [1, -1, 2, -2, 3, -3, 4, -4]).map((v) =>
        fromInt(v),
      );
    } else if (answer.d === 4n) {
      offsets = [
        fromFraction(1, 2),
        fromFraction(-1, 2),
        fromInt(1),
        fromInt(-1),
        fromInt(2),
        fromInt(-2),
        fromFraction(3, 2),
        fromFraction(-3, 2),
        fromFraction(1, 4),
        fromFraction(-1, 4),
      ];
    } else if (dp === 1) {
      const large = cmpSmallInt(ansAbs, 25);
      offsets = [
        fromFraction(1, 10),
        fromFraction(-1, 10),
        fromFraction(2, 10),
        fromFraction(-2, 10),
        fromInt(1),
        fromInt(-1),
        fromInt(2),
        fromInt(-2),
        fromFraction(3, 10),
        fromFraction(-3, 10),
        ...(large ? [fromInt(10), fromInt(-10)] : []),
      ];
    } else {
      offsets = [
        fromFraction(1, 100),
        fromFraction(-1, 100),
        fromFraction(2, 100),
        fromFraction(-2, 100),
        fromFraction(1, 10),
        fromFraction(-1, 10),
        fromFraction(2, 10),
        fromFraction(-2, 10),
        fromInt(1),
        fromInt(-1),
      ];
    }
  }

  const shuffledOffsets = rng.shuffle(offsets);
  for (const delta of shuffledOffsets) {
    if (candidates.length >= 4) break;
    const alt = add(answer, delta);
    if (answer.n >= 0n && alt.n < 0n) continue;
    if (isPositive && alt.n === 0n) continue;
    if (candidates.some((c) => eq(c, alt))) continue;
    if (!preferFraction && !ansIsInt && !isTerminatingDecimal(alt)) continue;
    candidates.push(alt);
  }

  // Fallback loop preserves parity/units digit for multiplication and integer type for integer answers
  let bump = 1;
  while (candidates.length < 4 && bump <= 40) {
    const stepVal =
      ansIsInt && integerOnly && op === 'mul'
        ? fromInt(bump * 10)
        : ansIsInt
          ? fromInt(!integerOnly && op === 'mul' ? bump * 2 : Math.abs(ansInt) < 20 ? bump : bump * 2)
          : preferFraction
            ? fromFraction(bump, answer.d)
            : answer.d === 2n
              ? fromInt(bump)
              : fromFraction(bump, pow10(decimalPlaces(answer) ?? 1));
    const alt = add(answer, stepVal);
    if (!candidates.some((c) => eq(c, alt)) && (isPositive ? alt.n > 0n : true)) {
      candidates.push(alt);
    }
    bump += 1;
  }

  return rng.shuffle(candidates).map((c) => formatCanonical(c, ansIsInt ? false : preferFraction));
}

function cmpSmallInt(r: Rational, threshold: number): boolean {
  return r.n >= BigInt(threshold) * r.d;
}

function sampleWithCooldown(
  factory: () => Question,
  cooldown: CooldownBuffer,
): Question {
  const lastKey = cooldown.keys.length > 0 ? cooldown.keys[cooldown.keys.length - 1] : null;
  let fallback: Question | null = null;

  for (let attempt = 0; attempt < MAX_GEN_RETRIES; attempt += 1) {
    const q = factory();
    if (!isCoolingDown(cooldown, q.canonicalKey)) {
      return q;
    }
    if (fallback === null || (fallback.canonicalKey === lastKey && q.canonicalKey !== lastKey)) {
      fallback = q;
    }
  }
  return fallback ?? factory();
}

export function normalizeClassicBounds(bounds: ClassicBounds): ClassicBounds {
  const addMinA = Math.max(1, Math.min(bounds.addMinA, bounds.addMaxA));
  const addMaxA = Math.max(1, Math.max(bounds.addMinA, bounds.addMaxA));
  const addMinB = Math.max(1, Math.min(bounds.addMinB, bounds.addMaxB));
  const addMaxB = Math.max(1, Math.max(bounds.addMinB, bounds.addMaxB));
  const mulMinA = Math.max(1, Math.min(bounds.mulMinA, bounds.mulMaxA));
  const mulMaxA = Math.max(1, Math.max(bounds.mulMinA, bounds.mulMaxA));
  const mulMinB = Math.max(1, Math.min(bounds.mulMinB, bounds.mulMaxB));
  const mulMaxB = Math.max(1, Math.max(bounds.mulMinB, bounds.mulMaxB));
  const ops = bounds.ops.length > 0 ? bounds.ops : DEFAULT_CLASSIC_BOUNDS.ops;
  return { addMinA, addMaxA, addMinB, addMaxB, mulMinA, mulMaxA, mulMinB, mulMaxB, ops };
}

function sampleClassicOnce(
  bounds: ClassicBounds,
  rng: Rng,
  mode: GameMode,
  withChoices: boolean,
): Question {
  const op = rng.pick(bounds.ops);
  if (op === 'add') {
    const a = rng.int(bounds.addMinA, bounds.addMaxA);
    const b = rng.int(bounds.addMinB, bounds.addMaxB);
    const left = fromInt(a);
    const right = fromInt(b);
    const ans = add(left, right);
    return buildQuestion({ mode, op: 'add', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
  }
  if (op === 'sub') {
    // Exact reverse of addition: sample a, b, display (a + b) - a -> answer b
    const a = rng.int(bounds.addMinA, bounds.addMaxA);
    const b = rng.int(bounds.addMinB, bounds.addMaxB);
    const left = fromInt(a + b);
    const right = fromInt(a);
    const ans = fromInt(b);
    return buildQuestion({ mode, op: 'sub', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
  }
  if (op === 'mul') {
    const a = rng.int(bounds.mulMinA, bounds.mulMaxA);
    const b = rng.int(bounds.mulMinB, bounds.mulMaxB);
    const swap = rng.bool(0.5);
    const left = fromInt(swap ? b : a);
    const right = fromInt(swap ? a : b);
    const ans = mul(left, right);
    return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
  }
  // Division: exact reverse of multiplication: sample a, b, display (a * b) / a -> answer b
  const a = rng.int(Math.max(1, bounds.mulMinA), Math.max(1, bounds.mulMaxA));
  const b = rng.int(bounds.mulMinB, bounds.mulMaxB);
  const left = fromInt(a * b);
  const right = fromInt(a);
  const ans = fromInt(b);
  return buildQuestion({ mode, op: 'div', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
}

export function generateClassicQuestion(
  bounds: ClassicBounds,
  rng: Rng,
  cooldown: CooldownBuffer,
  mode: GameMode = 'classic',
): Question {
  const safeBounds = normalizeClassicBounds(bounds);
  return sampleWithCooldown(() => sampleClassicOnce(safeBounds, rng, mode, false), cooldown);
}

function sampleQuant2x2(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const a = rng.int(12, 89);
  const b = rng.int(12, 89);
  const left = fromInt(a);
  const right = fromInt(b);
  const ans = mul(left, right);
  return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
}

function sampleNearSquare(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const mid = rng.pick([15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90]);
  const d = rng.int(1, 6);
  const swap = rng.bool(0.5);
  const left = fromInt(swap ? mid + d : mid - d);
  const right = fromInt(swap ? mid - d : mid + d);
  const ans = mul(left, right);
  return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, withChoices, rng });
}

function sampleQuarterDecimal(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const variant = rng.int(0, 2);
  if (variant === 0) {
    // k * 0.25 / 0.5 / 0.75 / 1.25 / 1.5
    const dec = rng.pick([
      fromFraction(1, 4),
      fromFraction(1, 2),
      fromFraction(3, 4),
      fromFraction(5, 4),
      fromFraction(3, 2),
    ]);
    const n = rng.int(4, 36) * (rng.bool(0.6) ? 2 : 1);
    const swap = rng.bool(0.5);
    const left = swap ? dec : fromInt(n);
    const right = swap ? fromInt(n) : dec;
    const ans = mul(left, right);
    return buildQuestion({ mode, op: 'mul', kind: 'decimal_op', left, right, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
  }
  if (variant === 1) {
    const a = fromFraction(rng.int(10, 95), 4);
    const b = fromFraction(rng.int(5, 60), 4);
    const isAdd = rng.bool(0.5);
    const left = isAdd ? a : (a.n >= b.n ? a : b);
    const right = isAdd ? b : (a.n >= b.n ? b : a);
    const ans = isAdd ? add(left, right) : sub(left, right);
    return buildQuestion({
      mode,
      op: isAdd ? 'add' : 'sub',
      kind: 'decimal_op',
      left,
      right,
      eqResult: ans,
      answer: ans,
      integerOnly: false,
      withChoices,
      rng,
    });
  }
  // Exact division by .25 or .5 or .75 -> integer or clean decimal
  const divisor = rng.pick([fromFraction(1, 4), fromFraction(1, 2), fromFraction(3, 4)]);
  const quotient = fromInt(rng.int(4, 48));
  const dividend = mul(divisor, quotient);
  return buildQuestion({
    mode,
    op: 'div',
    kind: 'decimal_op',
    left: dividend,
    right: divisor,
    eqResult: quotient,
    answer: quotient,
    integerOnly: false,
    withChoices,
    rng,
  });
}

function sampleEighthDecimal(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const num = rng.pick([1, 3, 5, 7, 9, 11]);
  const factor = fromFraction(num, 8);
  const mult = fromInt(rng.int(2, 16) * (rng.bool(0.5) ? 4 : 2));
  const swap = rng.bool(0.5);
  const left = swap ? factor : mult;
  const right = swap ? mult : factor;
  const ans = mul(left, right);
  return buildQuestion({
    mode,
    op: 'mul',
    kind: 'decimal_op',
    left,
    right,
    eqResult: ans,
    answer: ans,
    integerOnly: false,
    withChoices,
    rng,
  });
}

function sampleDecimal1dp2dp(rng: Rng, dp: 1 | 2, mode: GameMode, withChoices: boolean): Question {
  if (dp === 1) {
    const pickOp = rng.int(0, 3);
    if (pickOp === 0) {
      const a = fromFraction(rng.int(12, 99), 10);
      const b = fromFraction(rng.int(12, 89), 10);
      const ans = add(a, b);
      return buildQuestion({ mode, op: 'add', kind: 'decimal_op', left: a, right: b, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
    }
    if (pickOp === 1) {
      const b = fromFraction(rng.int(11, 79), 10);
      const ans = fromFraction(rng.int(11, 89), 10);
      const a = add(b, ans);
      return buildQuestion({ mode, op: 'sub', kind: 'decimal_op', left: a, right: b, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
    }
    if (pickOp === 2) {
      const a = fromFraction(rng.int(12, 88), 10);
      const b = fromInt(rng.pick([2, 3, 4, 5, 6, 8, 12, 15]));
      const swap = rng.bool(0.5);
      const left = swap ? b : a;
      const right = swap ? a : b;
      const ans = mul(left, right);
      return buildQuestion({ mode, op: 'mul', kind: 'decimal_op', left, right, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
    }
    // Exact division yielding 1 dp
    const divisor = fromInt(rng.int(3, 12));
    const quotient = fromFraction(rng.int(11, 89), 10);
    const dividend = mul(divisor, quotient);
    return buildQuestion({ mode, op: 'div', kind: 'decimal_op', left: dividend, right: divisor, eqResult: quotient, answer: quotient, integerOnly: false, withChoices, rng });
  }

  // 2 dp ops (exact terminating <= 2dp)
  const variant = rng.int(0, 2);
  if (variant === 0) {
    const a = fromFraction(rng.int(105, 995), 100);
    const b = fromFraction(rng.int(105, 495), 100);
    const ans = add(a, b);
    return buildQuestion({ mode, op: 'add', kind: 'decimal_op', left: a, right: b, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
  }
  if (variant === 1) {
    const b = fromFraction(rng.int(105, 495), 100);
    const ans = fromFraction(rng.int(105, 695), 100);
    const a = add(b, ans);
    return buildQuestion({ mode, op: 'sub', kind: 'decimal_op', left: a, right: b, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
  }
  const a = fromFraction(rng.int(12, 48), 10);
  const b = fromFraction(rng.pick([2, 4, 5, 6, 8, 12, 15, 25]), 10);
  const ans = mul(a, b);
  return buildQuestion({ mode, op: 'mul', kind: 'decimal_op', left: a, right: b, eqResult: ans, answer: ans, integerOnly: false, withChoices, rng });
}

const FRIENDLY_DENOMS = [2, 3, 4, 5, 6, 8, 10, 12] as const;

function sampleFriendlyFraction(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const variant = rng.int(0, 3);
  if (variant === 0 || variant === 1) {
    // Fraction * integer multiple of denominator -> clean integer or simple fraction
    const d = rng.pick(FRIENDLY_DENOMS);
    const n = rng.int(1, d - 1);
    const frac = fromFraction(n, d);
    const k = rng.int(2, 12);
    const mult = fromInt(d * k);
    const swap = rng.bool(0.5);
    const left = swap ? mult : frac;
    const right = swap ? frac : mult;
    const ans = mul(left, right);
    return buildQuestion({
      mode,
      op: 'mul',
      kind: 'fraction_op',
      left,
      right,
      eqResult: ans,
      answer: ans,
      integerOnly: false,
      preferFraction: true,
      withChoices,
      rng,
    });
  }
  // Compatible fraction add / sub with friendly denominators
  const pairs: readonly (readonly [number, number])[] = [
    [2, 4], [2, 6], [2, 8], [2, 10], [2, 12],
    [3, 6], [3, 12], [4, 8], [4, 12], [5, 10], [6, 12],
  ];
  const [d1, d2] = rng.pick(pairs);
  const a = fromFraction(rng.int(1, d1 * 2 - 1), d1);
  const b = fromFraction(rng.int(1, d2 - 1), d2);
  const isAdd = variant === 2;
  const left = isAdd ? a : (a.n * b.d >= b.n * a.d ? a : b);
  const right = isAdd ? b : (a.n * b.d >= b.n * a.d ? b : a);
  const ans = isAdd ? add(left, right) : sub(left, right);
  return buildQuestion({
    mode,
    op: isAdd ? 'add' : 'sub',
    kind: 'fraction_op',
    left,
    right,
    eqResult: ans,
    answer: ans,
    integerOnly: false,
    preferFraction: true,
    withChoices,
    rng,
  });
}

function sampleMissingOperand(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const variant = rng.int(0, 4);
  if (variant === 0) {
    // e.g. 66 * ? = 138.6
    const a = fromInt(rng.int(12, 85));
    const ans = fromFraction(rng.int(11, 49), rng.bool(0.65) ? 10 : 1);
    const prod = mul(a, ans);
    const hideLeft = rng.bool(0.35);
    return buildQuestion({
      mode,
      op: 'mul',
      kind: hideLeft ? 'missing_left' : 'missing_right',
      left: hideLeft ? ans : a,
      right: hideLeft ? a : ans,
      eqResult: prod,
      answer: hideLeft ? ans : ans,
      integerOnly: false,
      withChoices,
      rng,
    });
  }
  if (variant === 1) {
    // e.g. ? - 47 = 86
    const b = fromInt(rng.int(14, 98));
    const res = fromInt(rng.int(18, 125));
    const a = add(b, res);
    return buildQuestion({
      mode,
      op: 'sub',
      kind: 'missing_left',
      left: a,
      right: b,
      eqResult: res,
      answer: a,
      integerOnly: true,
      withChoices,
      rng,
    });
  }
  if (variant === 2) {
    // e.g. 143 - ? = 68
    const b = fromInt(rng.int(14, 95));
    const res = fromInt(rng.int(14, 95));
    const a = add(b, res);
    return buildQuestion({
      mode,
      op: 'sub',
      kind: 'missing_right',
      left: a,
      right: b,
      eqResult: res,
      answer: b,
      integerOnly: true,
      withChoices,
      rng,
    });
  }
  if (variant === 3) {
    // e.g. ? + 38 = 125 or 38 + ? = 125
    const a = fromInt(rng.int(16, 98));
    const b = fromInt(rng.int(16, 98));
    const res = add(a, b);
    const hideLeft = rng.bool(0.5);
    return buildQuestion({
      mode,
      op: 'add',
      kind: hideLeft ? 'missing_left' : 'missing_right',
      left: a,
      right: b,
      eqResult: res,
      answer: hideLeft ? a : b,
      integerOnly: true,
      withChoices,
      rng,
    });
  }
  // e.g. 432 / ? = 12 or ? / 8 = 14.5
  const d = fromInt(rng.int(3, 16));
  const q = rng.bool(0.4) ? fromFraction(rng.int(11, 39) * 5, 10) : fromInt(rng.int(6, 48));
  const dividend = mul(d, q);
  const hideLeft = rng.bool(0.45);
  return buildQuestion({
    mode,
    op: 'div',
    kind: hideLeft ? 'missing_left' : 'missing_right',
    left: dividend,
    right: d,
    eqResult: q,
    answer: hideLeft ? dividend : d,
    integerOnly: (decimalPlaces(hideLeft ? dividend : d) ?? 0) === 0,
    withChoices,
    rng,
  });
}

function samplePercent(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const presets: readonly { pctLabel: string; num: number; den: number; baseStep: number; minK: number; maxK: number }[] = [
    { pctLabel: '5', num: 1, den: 20, baseStep: 20, minK: 2, maxK: 30 },
    { pctLabel: '10', num: 1, den: 10, baseStep: 10, minK: 3, maxK: 95 },
    { pctLabel: '12.5', num: 1, den: 8, baseStep: 8, minK: 2, maxK: 40 },
    { pctLabel: '15', num: 3, den: 20, baseStep: 20, minK: 2, maxK: 25 },
    { pctLabel: '20', num: 1, den: 5, baseStep: 5, minK: 4, maxK: 60 },
    { pctLabel: '25', num: 1, den: 4, baseStep: 4, minK: 5, maxK: 80 },
    { pctLabel: '30', num: 3, den: 10, baseStep: 10, minK: 2, maxK: 45 },
    { pctLabel: '35', num: 7, den: 20, baseStep: 20, minK: 2, maxK: 20 },
    { pctLabel: '40', num: 2, den: 5, baseStep: 5, minK: 4, maxK: 50 },
    { pctLabel: '45', num: 9, den: 20, baseStep: 20, minK: 2, maxK: 20 },
    { pctLabel: '60', num: 3, den: 5, baseStep: 5, minK: 4, maxK: 40 },
    { pctLabel: '75', num: 3, den: 4, baseStep: 4, minK: 4, maxK: 50 },
    { pctLabel: '80', num: 4, den: 5, baseStep: 5, minK: 4, maxK: 40 },
    { pctLabel: '120', num: 6, den: 5, baseStep: 5, minK: 4, maxK: 30 },
  ];
  const p = rng.pick(presets);
  const k = rng.int(p.minK, p.maxK);
  const base = k * p.baseStep;
  const left = fromFraction(p.num, p.den);
  const right = fromInt(base);
  const ans = mul(left, right);
  return buildQuestion({
    mode,
    op: 'mul',
    kind: 'decimal_op',
    left,
    right,
    eqResult: ans,
    answer: ans,
    integerOnly: isInteger(ans),
    display: `${p.pctLabel}% of ${base}`,
    withChoices,
    rng,
    forcePrimaryTag: 'quant:percent',
  });
}

function samplePlaceValue(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const variant = rng.int(0, 1);
  if (variant === 0) {
    // Multiplication trap: e.g. 0.04 * 2500 or 450 * 0.02
    const small = fromFraction(rng.pick([2, 3, 4, 5, 6, 8, 12, 15, 25]), rng.pick([10, 100, 1000]));
    const big = fromInt(rng.int(2, 35) * rng.pick([10, 100, 1000]));
    const swap = rng.bool(0.5);
    const left = swap ? big : small;
    const right = swap ? small : big;
    const ans = mul(left, right);
    return buildQuestion({
      mode,
      op: 'mul',
      kind: 'decimal_op',
      left,
      right,
      eqResult: ans,
      answer: ans,
      integerOnly: isInteger(ans),
      withChoices,
      rng,
      forcePrimaryTag: 'quant:place_value',
    });
  }
  // Division trap: e.g. 3.6 / 0.06 or 240 / 0.08
  const divisorDen = rng.pick([10, 100]);
  const divisorNum = rng.pick([2, 3, 4, 5, 6, 8, 12]);
  const divisor = fromFraction(divisorNum, divisorDen);
  const quotient = fromInt(rng.int(3, 45) * rng.pick([1, 10]));
  const dividend = mul(divisor, quotient);
  return buildQuestion({
    mode,
    op: 'div',
    kind: 'decimal_op',
    left: dividend,
    right: divisor,
    eqResult: quotient,
    answer: quotient,
    integerOnly: isInteger(quotient),
    withChoices,
    rng,
    forcePrimaryTag: 'quant:place_value',
  });
}

const SQUARE_BASES = [
  13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 28, 29, 35, 45, 55, 65, 75, 85, 95,
] as const;

function sampleSquare(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const n = rng.pick(SQUARE_BASES);
  const r = fromInt(n);
  const ans = mul(r, r);
  return buildQuestion({
    mode,
    op: 'mul',
    kind: 'standard',
    left: r,
    right: r,
    eqResult: ans,
    answer: ans,
    integerOnly: true,
    display: `${n}\u00b2`,
    withChoices,
    rng,
    forcePrimaryTag: 'quant:square',
  });
}

function sampleQuantOnce(rng: Rng, mode: GameMode, withChoices: boolean): Question {
  const roll = rng.int(0, 99);
  if (roll < 10) return sampleQuant2x2(rng, mode, withChoices);
  if (roll < 22) return samplePercent(rng, mode, withChoices);
  if (roll < 32) return samplePlaceValue(rng, mode, withChoices);
  if (roll < 40) return sampleSquare(rng, mode, withChoices);
  if (roll < 50) return sampleNearSquare(rng, mode, withChoices);
  if (roll < 62) return sampleQuarterDecimal(rng, mode, withChoices);
  if (roll < 70) return sampleEighthDecimal(rng, mode, withChoices);
  if (roll < 79) return sampleDecimal1dp2dp(rng, rng.bool(0.6) ? 1 : 2, mode, withChoices);
  if (roll < 89) return sampleFriendlyFraction(rng, mode, withChoices);
  return sampleMissingOperand(rng, mode, withChoices);
}

export function generateQuantSprintQuestion(rng: Rng, cooldown: CooldownBuffer): Question {
  return sampleWithCooldown(() => sampleQuantOnce(rng, 'quant_sprint', false), cooldown);
}

export function generate80In8Question(
  rng: Rng,
  cooldown: CooldownBuffer,
  choiceMode: boolean,
): Question {
  return sampleWithCooldown(() => {
    // 80-in-8 blends sharp Classic speed facts (~35%) with Quant items (~65%)
    if (rng.bool(0.35)) {
      return sampleClassicOnce(DEFAULT_CLASSIC_BOUNDS, rng, 'quant_80_in_8', choiceMode);
    }
    return sampleQuantOnce(rng, 'quant_80_in_8', choiceMode);
  }, cooldown);
}

function samplePatternOnce(tag: PatternTag, rng: Rng, mode: GameMode): Question {
  // Addition carry patterns
  if (tag === 'add:no_carry' || tag === 'add:carry_10' || tag === 'add:carry_100' || tag === 'add:near_round') {
    for (let i = 0; i < MAX_GEN_RETRIES; i += 1) {
      const a = rng.int(11, 99);
      const b = rng.int(11, 99);
      const carries = countCarries(BigInt(a), BigInt(b));
      const ok =
        tag === 'add:no_carry'
          ? carries === 0
          : tag === 'add:carry_10'
            ? carries === 1
            : tag === 'add:carry_100'
              ? carries >= 2
              : (a % 10 >= 8 || a % 10 <= 2 || b % 10 >= 8 || b % 10 <= 2);
      if (ok) {
        const left = fromInt(a);
        const right = fromInt(b);
        const ans = add(left, right);
        return buildQuestion({ mode, op: 'add', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
      }
    }
    const left = fromInt(tag === 'add:no_carry' ? 23 : tag === 'add:carry_10' ? 47 : 68);
    const right = fromInt(tag === 'add:no_carry' ? 34 : tag === 'add:carry_10' ? 26 : 57);
    const ans = add(left, right);
    return buildQuestion({ mode, op: 'add', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
  }

  // Subtraction borrow patterns
  if (tag === 'sub:0borrow' || tag === 'sub:1borrow' || tag === 'sub:2borrow' || tag === 'sub:cross_100' || tag === 'sub:near_round') {
    for (let i = 0; i < MAX_GEN_RETRIES; i += 1) {
      const a = tag === 'sub:cross_100' ? rng.int(102, 189) : rng.int(25, 195);
      const b = rng.int(11, Math.min(99, a - 2));
      const diff = a - b;
      const borrows = countBorrows(BigInt(a), BigInt(b));
      const ok =
        tag === 'sub:0borrow'
          ? borrows === 0
          : tag === 'sub:1borrow'
            ? borrows === 1
            : tag === 'sub:2borrow'
              ? borrows >= 2
              : tag === 'sub:cross_100'
                ? a >= 100 && diff < 100
                : b % 10 >= 8 || b % 10 <= 2;
      if (ok) {
        const left = fromInt(a);
        const right = fromInt(b);
        const ans = sub(left, right);
        return buildQuestion({ mode, op: 'sub', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
      }
    }
    const fallback: [number, number] =
      tag === 'sub:0borrow' ? [87, 34] : tag === 'sub:1borrow' ? [92, 47] : [143, 68];
    const left = fromInt(fallback[0]);
    const right = fromInt(fallback[1]);
    const ans = sub(left, right);
    return buildQuestion({ mode, op: 'sub', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
  }

  // Multiplication table ×2..×12
  const mulMatch = /^mul:x(\d+)$/.exec(tag);
  if (mulMatch && mulMatch[1]) {
    const k = Number(mulMatch[1]);
    const other = rng.int(2, 100);
    const swap = rng.bool(0.5);
    const left = fromInt(swap ? other : k);
    const right = fromInt(swap ? k : other);
    const ans = mul(left, right);
    return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
  }

  if (tag === 'mul:teen_x_single') {
    const a = rng.int(11, 19);
    const b = rng.int(3, 9);
    const swap = rng.bool(0.5);
    const left = fromInt(swap ? b : a);
    const right = fromInt(swap ? a : b);
    const ans = mul(left, right);
    return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
  }

  if (tag === 'mul:2x1_carry') {
    for (let i = 0; i < MAX_GEN_RETRIES; i += 1) {
      const a = rng.int(13, 98);
      const b = rng.int(3, 9);
      if ((a % 10) * b >= 10) {
        const swap = rng.bool(0.5);
        const left = fromInt(swap ? b : a);
        const right = fromInt(swap ? a : b);
        const ans = mul(left, right);
        return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
      }
    }
    const left = fromInt(7);
    const right = fromInt(68);
    return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: mul(left, right), answer: mul(left, right), integerOnly: true, forcePrimaryTag: tag });
  }

  if (tag === 'mul:2x2_general') {
    const q = sampleQuant2x2(rng, mode, false);
    return { ...q, primaryTag: tag };
  }

  if (tag === 'mul:2x2_near_sq' || tag === 'quant:near_square') {
    const q = sampleNearSquare(rng, mode, false);
    return { ...q, primaryTag: tag };
  }

  if (tag === 'mul:x5_or_x25') {
    const a = rng.bool(0.5) ? 25 : 5;
    const b = rng.int(12, 96);
    const swap = rng.bool(0.5);
    const left = fromInt(swap ? b : a);
    const right = fromInt(swap ? a : b);
    const ans = mul(left, right);
    return buildQuestion({ mode, op: 'mul', kind: 'standard', left, right, eqResult: ans, answer: ans, integerOnly: true, forcePrimaryTag: tag });
  }

  // Division ÷2..÷12
  const divMatch = /^div:by(\d+)$/.exec(tag);
  if (divMatch && divMatch[1]) {
    const divisor = Number(divMatch[1]);
    const quotient = rng.int(2, 100);
    const dividend = divisor * quotient;
    return buildQuestion({
      mode,
      op: 'div',
      kind: 'standard',
      left: fromInt(dividend),
      right: fromInt(divisor),
      eqResult: fromInt(quotient),
      answer: fromInt(quotient),
      integerOnly: true,
      forcePrimaryTag: tag,
    });
  }

  if (tag === 'div:1digit_q' || tag === 'div:2digit_q' || tag === 'div:3digit_num') {
    const divisor = rng.int(2, 12);
    const quotient = tag === 'div:1digit_q' ? rng.int(2, 9) : rng.int(11, 89);
    const left = fromInt(divisor * quotient);
    const right = fromInt(divisor);
    return buildQuestion({ mode, op: 'div', kind: 'standard', left, right, eqResult: fromInt(quotient), answer: fromInt(quotient), integerOnly: true, forcePrimaryTag: tag });
  }

  // Quant tags
  if (tag === 'quant:decimal_quarter') {
    const q = sampleQuarterDecimal(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:decimal_eighth') {
    const q = sampleEighthDecimal(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:decimal_1dp') {
    const q = sampleDecimal1dp2dp(rng, 1, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:decimal_2dp') {
    const q = sampleDecimal1dp2dp(rng, 2, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:fraction_friendly') {
    const q = sampleFriendlyFraction(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:percent') {
    const q = samplePercent(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:place_value') {
    const q = samplePlaceValue(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:square') {
    const q = sampleSquare(rng, mode, false);
    return { ...q, primaryTag: tag };
  }
  if (tag === 'quant:missing_op') {
    const q = sampleMissingOperand(rng, mode, false);
    return { ...q, primaryTag: tag };
  }

  // Safe fallback
  return sampleClassicOnce(DEFAULT_CLASSIC_BOUNDS, rng, mode, false);
}

export function generateForPattern(
  tag: PatternTag,
  rng: Rng,
  cooldown: CooldownBuffer,
  mode: GameMode = 'pattern_drill',
): Question {
  return sampleWithCooldown(() => samplePatternOnce(tag, rng, mode), cooldown);
}

/** Rebuilds a live Question from a previous AttemptRecord (for Replay 20 Slowest). */
export function questionFromSerialized(params: {
  id: string;
  canonicalKey: string;
  op: Operation;
  kind: QuestionKind;
  left: Rational;
  right: Rational;
  eqResult: Rational;
  answer: Rational;
  integerOnly: boolean;
  display: string;
  acceptedForms: readonly string[];
  patternTags: readonly PatternTag[];
  primaryTag: PatternTag;
}): Question {
  return {
    ...params,
    mode: 'replay_slowest',
  };
}

export function checkQuestionInvariant(q: Question): boolean {
  const { op, kind, left, right, eqResult, answer } = q;
  if (kind === 'standard' || kind === 'decimal_op' || kind === 'fraction_op') {
    const computed =
      op === 'add' ? add(left, right) : op === 'sub' ? sub(left, right) : op === 'mul' ? mul(left, right) : div(left, right);
    return eq(computed, eqResult) && eq(eqResult, answer);
  }
  if (kind === 'missing_left') {
    const computed =
      op === 'add' ? add(left, right) : op === 'sub' ? sub(left, right) : op === 'mul' ? mul(left, right) : div(left, right);
    return eq(computed, eqResult) && eq(left, answer);
  }
  // missing_right
  const computed =
    op === 'add' ? add(left, right) : op === 'sub' ? sub(left, right) : op === 'mul' ? mul(left, right) : div(left, right);
  return eq(computed, eqResult) && eq(right, answer);
}
