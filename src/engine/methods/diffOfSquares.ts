import { formatDisplay, fromInt, isInteger, mul, sub, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const diffOfSquaresPlugin: MethodPlugin = {
  id: 'diff-of-squares',
  name: 'Difference of squares',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= 8 || b <= 8) return false;
    const diff = Math.abs(a - b);
    return diff >= 2 && diff <= 16 && diff % 2 === 0;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;
    const diff = Math.abs(a - b);
    if (diff === 0 || diff % 2 !== 0) return null;
    const mid = (a + b) / 2;
    const d = diff / 2;
    const mR = fromInt(mid);
    const dR = fromInt(d);
    const mSq = mul(mR, mR);
    const dSq = mul(dR, dR);
    const total = sub(mSq, dSq);
    const friendlyMid = mid % 10 === 0 || mid % 5 === 0;
    const cost = friendlyMid && d <= 4 ? 1.5 : friendlyMid ? 2.1 : 3.4;

    return {
      id: 'diff-of-squares',
      name: 'Difference of squares',
      summary: `Center both factors at ${mid}: ${mid}\u00b2 \u2212 ${d}\u00b2.`,
      cognitiveCost: cost,
      steps: [
        step(
          'Midpoint form',
          `(${mid} \u2212 ${d})(${mid} + ${d}) = ${mid}\u00b2 \u2212 ${d}\u00b2`,
          mul(fromInt(a), fromInt(b)),
          sub(mSq, dSq),
          total,
        ),
        step(
          'Evaluate squares',
          `${formatDisplay(mSq)} \u2212 ${formatDisplay(dSq)}`,
          sub(mSq, dSq),
          total,
          total,
        ),
        step(
          'Subtract',
          `= ${formatDisplay(total)}`,
          total,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `dos:${mid}:${d}`,
    };
  },
};
