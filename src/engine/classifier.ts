import { abs, decimalPlaces, isInteger, sub, toSafeInt } from './rational';
import type { Operation, PatternTag, QuestionKind, Rational } from './types';

export const PATTERN_LABELS: Record<PatternTag, string> = {
  'add:no_carry': 'Addition (no carry)',
  'add:carry_10': 'Addition (ones carry)',
  'add:carry_100': 'Addition (multi-carry)',
  'add:near_round': 'Addition (near round)',
  'sub:0borrow': 'Subtraction (no borrow)',
  'sub:1borrow': 'Subtraction (1 borrow)',
  'sub:2borrow': 'Subtraction (2 borrows)',
  'sub:cross_100': 'Subtraction (cross 100)',
  'sub:near_round': 'Subtraction (near round)',
  'mul:x2': 'Multiplication ×2',
  'mul:x3': 'Multiplication ×3',
  'mul:x4': 'Multiplication ×4',
  'mul:x5': 'Multiplication ×5',
  'mul:x6': 'Multiplication ×6',
  'mul:x7': 'Multiplication ×7',
  'mul:x8': 'Multiplication ×8',
  'mul:x9': 'Multiplication ×9',
  'mul:x10': 'Multiplication ×10',
  'mul:x11': 'Multiplication ×11',
  'mul:x12': 'Multiplication ×12',
  'mul:teen_x_single': 'Multiplication (teen × single)',
  'mul:2x1_carry': 'Multiplication (2×1 with carry)',
  'mul:2x2_general': 'Multiplication (2×2)',
  'mul:2x2_near_sq': 'Multiplication (near-square)',
  'mul:x5_or_x25': 'Multiplication (×5 / ×25)',
  'div:by2': 'Division ÷2',
  'div:by3': 'Division ÷3',
  'div:by4': 'Division ÷4',
  'div:by5': 'Division ÷5',
  'div:by6': 'Division ÷6',
  'div:by7': 'Division ÷7',
  'div:by8': 'Division ÷8',
  'div:by9': 'Division ÷9',
  'div:by10': 'Division ÷10',
  'div:by11': 'Division ÷11',
  'div:by12': 'Division ÷12',
  'div:1digit_q': 'Division (1-digit quotient)',
  'div:2digit_q': 'Division (2-digit quotient)',
  'div:3digit_num': 'Division (3-digit dividend)',
  'quant:decimal_quarter': 'Decimals (.25 / .5 / .75)',
  'quant:decimal_eighth': 'Decimals (eighths)',
  'quant:decimal_1dp': 'Decimals (1 dp)',
  'quant:decimal_2dp': 'Decimals (2 dp)',
  'quant:fraction_friendly': 'Friendly fractions',
  'quant:missing_op': 'Missing operand',
  'quant:near_square': 'Near-square products',
  'quant:percent': 'Percentages',
  'quant:place_value': 'Place-value scaling',
  'quant:square': 'Squares (n\u00b2)',
};

export function getPatternOp(tag: PatternTag): Operation {
  if (tag.startsWith('add:')) return 'add';
  if (tag.startsWith('sub:')) return 'sub';
  if (tag.startsWith('mul:')) return 'mul';
  if (tag.startsWith('div:')) return 'div';
  if (tag === 'quant:near_square') return 'mul';
  return 'mul';
}

export const CLASSIC_PRIMARY_PATTERNS: readonly PatternTag[] = [
  'add:no_carry',
  'add:carry_10',
  'add:carry_100',
  'sub:0borrow',
  'sub:1borrow',
  'sub:2borrow',
  'mul:x2',
  'mul:x3',
  'mul:x4',
  'mul:x5',
  'mul:x6',
  'mul:x7',
  'mul:x8',
  'mul:x9',
  'mul:x10',
  'mul:x11',
  'mul:x12',
  'div:by2',
  'div:by3',
  'div:by4',
  'div:by5',
  'div:by6',
  'div:by7',
  'div:by8',
  'div:by9',
  'div:by10',
  'div:by11',
  'div:by12',
];

export const CLASSIC_DRILL_PATTERNS: readonly PatternTag[] = [
  ...CLASSIC_PRIMARY_PATTERNS,
  'mul:teen_x_single',
  'mul:2x1_carry',
];

export const QUANT_DRILL_PATTERNS: readonly PatternTag[] = [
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

const QUANT_PATTERN_SET = new Set<PatternTag>([...QUANT_DRILL_PATTERNS, 'quant:near_square']);

export function isQuantPattern(tag: PatternTag): boolean {
  return tag.startsWith('quant:') || QUANT_PATTERN_SET.has(tag);
}

export const DEFAULT_BANDIT_ARMS: readonly PatternTag[] = [
  ...CLASSIC_PRIMARY_PATTERNS,
  ...QUANT_DRILL_PATTERNS,
];

export const DRILLABLE_PATTERNS: readonly PatternTag[] = [
  ...CLASSIC_DRILL_PATTERNS,
  ...QUANT_DRILL_PATTERNS,
];

export function countCarries(a: bigint, b: bigint): number {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  let carry = 0n;
  let carries = 0;
  while (x > 0n || y > 0n) {
    const sum = (x % 10n) + (y % 10n) + carry;
    if (sum >= 10n) {
      carries += 1;
      carry = 1n;
    } else {
      carry = 0n;
    }
    x /= 10n;
    y /= 10n;
  }
  return carries;
}

export function countBorrows(minuend: bigint, subtrahend: bigint): number {
  let top = minuend < 0n ? -minuend : minuend;
  let bot = subtrahend < 0n ? -subtrahend : subtrahend;
  if (top < bot) {
    const tmp = top;
    top = bot;
    bot = tmp;
  }
  let borrow = 0n;
  let borrows = 0;
  while (top > 0n || bot > 0n) {
    const td = (top % 10n) - borrow;
    const bd = bot % 10n;
    if (td < bd) {
      borrows += 1;
      borrow = 1n;
    } else {
      borrow = 0n;
    }
    top /= 10n;
    bot /= 10n;
  }
  return borrows;
}

function isNearRound(n: bigint): boolean {
  const a = n < 0n ? -n : n;
  if (a < 7n) return false;
  const r = a % 10n;
  return r >= 8n || r <= 2n;
}

function isNearSquarePair(a: bigint, b: bigint): boolean {
  if (a < 11n || b < 11n) return false;
  const diff = a >= b ? a - b : b - a;
  if (diff === 0n || diff % 2n !== 0n || diff > 12n) return false;
  const mid = (a + b) / 2n;
  return mid % 5n === 0n;
}

function mulTableTag(k: number): PatternTag | null {
  switch (k) {
    case 2:
      return 'mul:x2';
    case 3:
      return 'mul:x3';
    case 4:
      return 'mul:x4';
    case 5:
      return 'mul:x5';
    case 6:
      return 'mul:x6';
    case 7:
      return 'mul:x7';
    case 8:
      return 'mul:x8';
    case 9:
      return 'mul:x9';
    case 10:
      return 'mul:x10';
    case 11:
      return 'mul:x11';
    case 12:
      return 'mul:x12';
    default:
      return null;
  }
}

function divTableTag(k: number): PatternTag | null {
  switch (k) {
    case 2:
      return 'div:by2';
    case 3:
      return 'div:by3';
    case 4:
      return 'div:by4';
    case 5:
      return 'div:by5';
    case 6:
      return 'div:by6';
    case 7:
      return 'div:by7';
    case 8:
      return 'div:by8';
    case 9:
      return 'div:by9';
    case 10:
      return 'div:by10';
    case 11:
      return 'div:by11';
    case 12:
      return 'div:by12';
    default:
      return null;
  }
}

export interface ClassifiableQuestion {
  readonly op: Operation;
  readonly kind: QuestionKind;
  readonly left: Rational;
  readonly right: Rational;
  readonly eqResult: Rational;
  readonly answer: Rational;
}

export function classifyQuestion(q: ClassifiableQuestion): {
  patternTags: PatternTag[];
  primaryTag: PatternTag;
} {
  const tags = new Set<PatternTag>();
  let primaryTag: PatternTag | null = null;

  if (q.kind === 'missing_left' || q.kind === 'missing_right') {
    tags.add('quant:missing_op');
    primaryTag = 'quant:missing_op';
  }

  if (q.kind === 'fraction_op') {
    tags.add('quant:fraction_friendly');
    if (!primaryTag) primaryTag = 'quant:fraction_friendly';
  }

  if (q.kind === 'decimal_op') {
    const operands = [q.left, q.right, q.answer];
    const hasEighth = operands.some((r) => r.d === 8n);
    const hasQuarter = operands.some((r) => r.d === 4n || r.d === 2n);
    const places = operands.map((r) => decimalPlaces(r) ?? 0);
    const maxDp = Math.max(...places);

    if (hasEighth) {
      tags.add('quant:decimal_eighth');
      if (!primaryTag) primaryTag = 'quant:decimal_eighth';
    }
    if (hasQuarter) {
      tags.add('quant:decimal_quarter');
      if (!primaryTag) primaryTag = 'quant:decimal_quarter';
    }
    if (maxDp >= 2) {
      tags.add('quant:decimal_2dp');
      if (!primaryTag) primaryTag = 'quant:decimal_2dp';
    } else if (maxDp === 1) {
      tags.add('quant:decimal_1dp');
      if (!primaryTag) primaryTag = 'quant:decimal_1dp';
    }
  }

  // Integer arithmetic tags (also enrich missing-op and standard questions)
  if (q.kind === 'standard' && isInteger(q.left) && isInteger(q.right) && isInteger(q.answer)) {
    const a = q.left.n;
    const b = q.right.n;
    const ans = q.answer.n;

    if (q.op === 'add') {
      const carries = countCarries(a, b);
      const baseTag: PatternTag =
        carries === 0 ? 'add:no_carry' : carries === 1 ? 'add:carry_10' : 'add:carry_100';
      tags.add(baseTag);
      primaryTag = baseTag;
      if (isNearRound(a) || isNearRound(b)) {
        tags.add('add:near_round');
      }
    } else if (q.op === 'sub') {
      const borrows = countBorrows(a, b);
      const baseTag: PatternTag =
        borrows === 0 ? 'sub:0borrow' : borrows === 1 ? 'sub:1borrow' : 'sub:2borrow';
      tags.add(baseTag);
      primaryTag = baseTag;
      if (a >= 100n && ans < 100n) {
        tags.add('sub:cross_100');
      }
      if (isNearRound(b)) {
        tags.add('sub:near_round');
      }
    } else if (q.op === 'mul') {
      const absA = abs(q.left).n;
      const absB = abs(q.right).n;
      const small = absA <= absB ? absA : absB;
      const big = absA <= absB ? absB : absA;
      const smallInt = toSafeInt({ n: small, d: 1n });
      const bigInt = toSafeInt({ n: big, d: 1n });

      if (isNearSquarePair(absA, absB)) {
        tags.add('mul:2x2_near_sq');
        tags.add('quant:near_square');
        primaryTag = 'mul:2x2_near_sq';
      }

      if (smallInt !== null && smallInt >= 2 && smallInt <= 12) {
        const tbl = mulTableTag(smallInt);
        if (tbl) {
          tags.add(tbl);
          if (!primaryTag) primaryTag = tbl;
        }
      }

      if (big >= 11n && big <= 19n && small >= 2n && small <= 9n) {
        tags.add('mul:teen_x_single');
      }

      if (small >= 2n && small <= 9n && big >= 10n && big <= 99n) {
        if ((small * (big % 10n)) >= 10n) {
          tags.add('mul:2x1_carry');
        }
      }

      if (absA >= 10n && absB >= 10n) {
        tags.add('mul:2x2_general');
        if (!primaryTag) primaryTag = 'mul:2x2_general';
      }

      if (
        (bigInt !== null && (bigInt === 25 || bigInt % 10 === 5)) ||
        (smallInt !== null && (smallInt === 5 || smallInt === 25))
      ) {
        tags.add('mul:x5_or_x25');
      }

      if (!primaryTag) {
        primaryTag = smallInt !== null && smallInt >= 2 && smallInt <= 12 ? (mulTableTag(smallInt) ?? 'mul:2x2_general') : 'mul:2x2_general';
      }
    } else if (q.op === 'div') {
      const divInt = toSafeInt(abs(q.right));
      if (divInt !== null && divInt >= 2 && divInt <= 12) {
        const dTag = divTableTag(divInt);
        if (dTag) {
          tags.add(dTag);
          primaryTag = dTag;
        }
      }
      if (ans < 10n) {
        tags.add('div:1digit_q');
      } else {
        tags.add('div:2digit_q');
      }
      if (a >= 100n) {
        tags.add('div:3digit_num');
      }
      if (!primaryTag) primaryTag = 'div:2digit_q';
    }
  } else if (q.kind === 'missing_left' || q.kind === 'missing_right') {
    // Also detect near-zero diff or specific decimal tags if helpful
    const diff = abs(sub(q.left, q.right));
    if (decimalPlaces(diff) === 0 && q.op === 'sub' && diff.n === 0n) {
      tags.add('sub:0borrow');
    }
  }

  if (!primaryTag) {
    primaryTag = q.op === 'add' ? 'add:no_carry' : q.op === 'sub' ? 'sub:0borrow' : q.op === 'mul' ? 'mul:2x2_general' : 'div:2digit_q';
    tags.add(primaryTag);
  }

  return {
    patternTags: [...tags],
    primaryTag,
  };
}
