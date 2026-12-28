import {
  add,
  decimalPlaces,
  div,
  formatDisplay,
  fromInt,
  isInteger,
  isTerminatingDecimal,
  mul,
  pow10,
  sub,
} from '../rational';
import type { Operation, Question, Rational } from '../types';
import { step, type MethodExplanation, type MethodStep } from './types';

function invertEquation(q: Question): {
  op: Operation;
  left: Rational;
  right: Rational;
  display: string;
} {
  if (q.kind === 'missing_left') {
    if (q.op === 'add') {
      // ? + right = eqResult  =>  eqResult - right
      return { op: 'sub', left: q.eqResult, right: q.right, display: `${formatDisplay(q.eqResult)} \u2212 ${formatDisplay(q.right)}` };
    }
    if (q.op === 'sub') {
      // ? - right = eqResult  =>  eqResult + right
      return { op: 'add', left: q.eqResult, right: q.right, display: `${formatDisplay(q.eqResult)} + ${formatDisplay(q.right)}` };
    }
    if (q.op === 'mul') {
      // ? * right = eqResult  =>  eqResult / right
      return { op: 'div', left: q.eqResult, right: q.right, display: `${formatDisplay(q.eqResult)} \u00f7 ${formatDisplay(q.right)}` };
    }
    // ? / right = eqResult  =>  eqResult * right
    return { op: 'mul', left: q.eqResult, right: q.right, display: `${formatDisplay(q.eqResult)} \u00d7 ${formatDisplay(q.right)}` };
  }

  // missing_right
  if (q.op === 'add') {
    // left + ? = eqResult  =>  eqResult - left
    return { op: 'sub', left: q.eqResult, right: q.left, display: `${formatDisplay(q.eqResult)} \u2212 ${formatDisplay(q.left)}` };
  }
  if (q.op === 'sub') {
    // left - ? = eqResult  =>  left - eqResult
    return { op: 'sub', left: q.left, right: q.eqResult, display: `${formatDisplay(q.left)} \u2212 ${formatDisplay(q.eqResult)}` };
  }
  if (q.op === 'mul') {
    // left * ? = eqResult  =>  eqResult / left
    return { op: 'div', left: q.eqResult, right: q.left, display: `${formatDisplay(q.eqResult)} \u00f7 ${formatDisplay(q.left)}` };
  }
  // left / ? = eqResult  =>  left / eqResult
  return { op: 'div', left: q.left, right: q.eqResult, display: `${formatDisplay(q.left)} \u00f7 ${formatDisplay(q.eqResult)}` };
}

function buildDecimalChunkDivision(dividend: Rational, divisor: Rational, answer: Rational): MethodStep[] | null {
  if (!isTerminatingDecimal(dividend) || !isInteger(divisor) || !isTerminatingDecimal(answer)) return null;
  const ansPlaces = decimalPlaces(answer) ?? 0;
  const intPart = answer.n / answer.d;
  if (intPart <= 0n || ansPlaces === 0) return null;
  const anchorDividend = mul(divisor, fromInt(intPart));
  const remDividend = sub(dividend, anchorDividend);
  if (remDividend.n <= 0n) return null;
  const remQuotient = div(remDividend, divisor);
  return [
    step(
      'Chunk dividend',
      `(${formatDisplay(anchorDividend)} + ${formatDisplay(remDividend)}) \u00f7 ${formatDisplay(divisor)}`,
      add(anchorDividend, remDividend),
      dividend,
      dividend,
    ),
    step(
      'Whole + decimal',
      `${formatDisplay(fromInt(intPart))} + ${formatDisplay(remQuotient)} = ${formatDisplay(answer)}`,
      add(fromInt(intPart), remQuotient),
      answer,
      answer,
    ),
  ];
}

export type ArithmeticResolver = (inner: Question) => MethodExplanation[];

/**
 * Inverts a missing-operand problem into a standard arithmetic expression, then chains directly
 * into the arithmetic strategy plugins so the user gets the complete mental-math breakdown.
 */
export function buildMissingOpMethods(
  q: Question,
  resolveArithmetic: ArithmeticResolver,
): MethodExplanation[] {
  if (q.kind !== 'missing_left' && q.kind !== 'missing_right') return [];

  const inv = invertEquation(q);
  const invertStep = step(
    'Isolate ?',
    `${q.display}  \u21d2  ? = ${inv.display}`,
    q.answer,
    inv.op === 'add'
      ? add(inv.left, inv.right)
      : inv.op === 'sub'
        ? sub(inv.left, inv.right)
        : inv.op === 'mul'
          ? mul(inv.left, inv.right)
          : div(inv.left, inv.right),
    q.answer,
  );

  const isDec = !isInteger(inv.left) || !isInteger(inv.right);
  const invertedQ: Question = {
    id: `${q.id}-inv`,
    canonicalKey: `${inv.op}|inv|${inv.left.n}/${inv.left.d}|${inv.right.n}/${inv.right.d}`,
    mode: q.mode,
    op: inv.op,
    kind: isDec ? 'decimal_op' : 'standard',
    left: inv.left,
    right: inv.right,
    eqResult: q.answer,
    answer: q.answer,
    integerOnly: isInteger(q.answer),
    display: inv.display,
    acceptedForms: q.acceptedForms,
    patternTags: q.patternTags,
    primaryTag: q.primaryTag,
  };

  const results: MethodExplanation[] = [];

  // Special decimal chunking path for cases like 138.6 / 66 -> (132 + 6.6) / 66 = 2.1
  if (inv.op === 'div' && isDec) {
    const chunkSteps = buildDecimalChunkDivision(inv.left, inv.right, q.answer);
    if (chunkSteps) {
      results.push({
        id: 'missing-op-chunk',
        name: 'Invert and chunk',
        summary: `Rewrite as ${inv.display}, then peel off the clean whole multiple.`,
        cognitiveCost: 1.75,
        steps: [invertStep, ...chunkSteps],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `mo-chunk:${inv.display}`,
      });
    }
  }

  // Chain directly into matching arithmetic plugins (distributive, add-up, shift-base, halving, etc.)
  const chained = resolveArithmetic(invertedQ);
  for (const m of chained) {
    results.push({
      id: `missing-op:${m.id}`,
      name: `Invert + ${m.name.toLowerCase()}`,
      summary: `Rewrite as ${inv.display}, then apply ${m.name.toLowerCase()}.`,
      cognitiveCost: m.cognitiveCost + 0.35,
      steps: [invertStep, ...m.steps],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `mo:${m.signature}`,
    });
  }

  // Guarantee at least one fallback step if decimals were unusual
  if (results.length === 0) {
    const dp = Math.max(decimalPlaces(inv.left) ?? 0, decimalPlaces(inv.right) ?? 0);
    const scale = fromInt(pow10(dp));
    const opSym =
      inv.op === 'add' ? '+' : inv.op === 'sub' ? '\u2212' : inv.op === 'mul' ? '\u00d7' : '\u00f7';
    const evalVal =
      inv.op === 'add'
        ? add(inv.left, inv.right)
        : inv.op === 'sub'
          ? sub(inv.left, inv.right)
          : inv.op === 'mul'
            ? mul(inv.left, inv.right)
            : div(mul(inv.left, scale), mul(inv.right, scale));
    const expr =
      inv.op === 'div'
        ? `${formatDisplay(mul(inv.left, scale))} \u00f7 ${formatDisplay(mul(inv.right, scale))} = ${formatDisplay(q.answer)}`
        : `${formatDisplay(inv.left)} ${opSym} ${formatDisplay(inv.right)} = ${formatDisplay(q.answer)}`;
    results.push({
      id: 'missing-op-invert',
      name: 'Direct inversion',
      summary: `Rearrange the equation to isolate ? as ${inv.display}.`,
      cognitiveCost: 2.8,
      steps: [
        invertStep,
        step('Evaluate', expr, evalVal, q.answer, q.answer),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `mo-direct:${inv.display}`,
    });
  }

  return results;
}
