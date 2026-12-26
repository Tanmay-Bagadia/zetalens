import { add, div, formatDisplay, fromInt, isInteger, mul, sub, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const anchorChunkDividePlugin: MethodPlugin = {
  id: 'anchor-chunk-div',
  name: 'Anchor chunking',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'div') return false;
    if (!isInteger(q.left) || !isInteger(q.right) || !isInteger(q.answer)) return false;
    const d = toSafeInt(q.right);
    const ans = toSafeInt(q.answer);
    return d !== null && ans !== null && d >= 2 && ans >= 11;
  },
  build(q: Question): MethodExplanation | null {
    const dividend = toSafeInt(q.left);
    const divisor = toSafeInt(q.right);
    const quotient = toSafeInt(q.answer);
    if (dividend === null || divisor === null || quotient === null) return null;

    // Pick friendly anchor quotient (multiple of 10 or 5 <= quotient)
    const anchorQ = Math.floor(quotient / 10) * 10;
    const remQ = quotient - anchorQ;
    if (anchorQ <= 0 || remQ <= 0) return null;

    const anchorPart = divisor * anchorQ;
    const remPart = dividend - anchorPart;
    const p1 = div(fromInt(anchorPart), fromInt(divisor));
    const p2 = div(fromInt(remPart), fromInt(divisor));
    const total = add(p1, p2);

    return {
      id: 'anchor-chunk-div',
      name: 'Anchor chunking',
      summary: `Split ${dividend} into a clean multiple (${anchorPart}) plus remainder (${remPart}).`,
      cognitiveCost: 1.9,
      steps: [
        step(
          'Split dividend',
          `(${anchorPart} + ${remPart}) \u00f7 ${divisor}`,
          add(fromInt(anchorPart), fromInt(remPart)),
          fromInt(dividend),
          fromInt(dividend),
        ),
        step(
          'Anchor chunk',
          `${anchorPart} \u00f7 ${divisor} = ${anchorQ}`,
          p1,
          fromInt(anchorQ),
          fromInt(anchorQ),
        ),
        step(
          'Remainder chunk',
          `${remPart} \u00f7 ${divisor} = ${remQ}`,
          p2,
          fromInt(remQ),
          fromInt(remQ),
        ),
        step(
          'Add quotients',
          `${anchorQ} + ${remQ} = ${formatDisplay(total)}`,
          total,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `chunk-div:${anchorPart}+${remPart}:${divisor}`,
    };
  },
};

export const halvingDividePlugin: MethodPlugin = {
  id: 'halving-div',
  name: 'Repeated halving',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'div') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const d = toSafeInt(q.right);
    const n = toSafeInt(q.left);
    return d !== null && n !== null && d >= 4 && d % 2 === 0 && n % 2 === 0;
  },
  build(q: Question): MethodExplanation | null {
    const nStart = toSafeInt(q.left);
    const dStart = toSafeInt(q.right);
    if (nStart === null || dStart === null) return null;

    let n = nStart;
    let d = dStart;
    const steps = [];
    let iter = 0;
    while (d % 2 === 0 && n % 2 === 0 && d >= 2 && iter < 4) {
      const nextN = n / 2;
      const nextD = d / 2;
      steps.push(
        step(
          iter === 0 ? 'Halve both' : 'Halve again',
          `${n} \u00f7 ${d} = ${nextN} \u00f7 ${nextD}`,
          div(fromInt(n), fromInt(d)),
          div(fromInt(nextN), fromInt(nextD)),
          div(fromInt(nextN), fromInt(nextD)),
        ),
      );
      n = nextN;
      d = nextD;
      iter += 1;
      if (d === 1) break;
    }
    if (steps.length === 0) return null;
    const finalQ = div(fromInt(n), fromInt(d));
    steps.push(step('Result', `= ${formatDisplay(finalQ)}`, finalQ, q.answer, q.answer));
    return {
      id: 'halving-div',
      name: 'Repeated halving',
      summary: `Divide both numbers by 2 until the divisor is trivial.`,
      cognitiveCost: d === 1 ? 1.7 : 2.2,
      steps,
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `hdiv:${n}:${d}`,
    };
  },
};

export const overshootDividePlugin: MethodPlugin = {
  id: 'overshoot-div',
  name: 'Overshoot multiple',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'div') return false;
    if (!isInteger(q.left) || !isInteger(q.right) || !isInteger(q.answer)) return false;
    const ans = toSafeInt(q.answer);
    return ans !== null && ans >= 16 && ans % 10 >= 6;
  },
  build(q: Question): MethodExplanation | null {
    const dividend = toSafeInt(q.left);
    const divisor = toSafeInt(q.right);
    const quotient = toSafeInt(q.answer);
    if (dividend === null || divisor === null || quotient === null) return null;

    const ceilQ = Math.ceil(quotient / 10) * 10;
    const diffQ = ceilQ - quotient;
    const ceilNum = divisor * ceilQ;
    const diffNum = ceilNum - dividend;
    const check = sub(fromInt(ceilQ), div(fromInt(diffNum), fromInt(divisor)));
    return {
      id: 'overshoot-div',
      name: 'Overshoot multiple',
      summary: `Jump past ${dividend} to ${ceilNum} (${divisor} \u00d7 ${ceilQ}), then walk back.`,
      cognitiveCost: diffQ <= 2 ? 1.85 : 2.6,
      steps: [
        step(
          'Upper anchor',
          `${divisor} \u00d7 ${ceilQ} = ${ceilNum}`,
          mul(fromInt(divisor), fromInt(ceilQ)),
          fromInt(ceilNum),
          fromInt(ceilQ),
        ),
        step(
          'Overshoot',
          `${ceilNum} \u2212 ${dividend} = ${diffNum} (${diffQ} groups)`,
          div(fromInt(diffNum), fromInt(divisor)),
          fromInt(diffQ),
          fromInt(diffQ),
        ),
        step(
          'Subtract back',
          `${ceilQ} \u2212 ${diffQ} = ${formatDisplay(check)}`,
          check,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `odiv:${ceilQ}-${diffQ}:${divisor}`,
    };
  },
};
