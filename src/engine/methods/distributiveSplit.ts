import { add, formatDisplay, fromInt, isInteger, mul, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const distributiveSplitPlugin: MethodPlugin = {
  id: 'distributive-split',
  name: 'Left-to-right split',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= 0 || b <= 0) return false;
    return Math.max(a, b) >= 11;
  },
  build(q: Question): MethodExplanation | null {
    const aRaw = toSafeInt(q.left);
    const bRaw = toSafeInt(q.right);
    if (aRaw === null || bRaw === null) return null;

    // Split the larger operand by place value (keeps single-digit multiplier intact when possible)
    const [fixed, splitTarget] =
      aRaw <= bRaw ? [aRaw, bRaw] : [bRaw, aRaw];
    if (splitTarget < 11) return null;

    const tens = Math.floor(splitTarget / 10) * 10;
    const ones = splitTarget % 10;
    if (ones === 0) return null;

    const fR = fromInt(fixed);
    const tR = fromInt(tens);
    const oR = fromInt(ones);

    if (fixed <= 12) {
      const p1 = mul(fR, tR);
      const p2 = mul(fR, oR);
      const total = add(p1, p2);
      const cost = fixed <= 5 ? 2.2 : ones <= 3 || ones === 5 ? 2.5 : 3.0;
      return {
        id: 'distributive-split',
        name: 'Left-to-right split',
        summary: `Break ${splitTarget} into ${tens} + ${ones} and multiply from the left.`,
        cognitiveCost: cost,
        steps: [
          step(
            'Split operand',
            `${fixed} \u00d7 (${tens} + ${ones}) = (${fixed} \u00d7 ${tens}) + (${fixed} \u00d7 ${ones})`,
            mul(fR, fromInt(splitTarget)),
            add(p1, p2),
            total,
          ),
          step(
            'Partial products',
            `${formatDisplay(p1)} + ${formatDisplay(p2)}`,
            add(p1, p2),
            total,
            total,
          ),
          step(
            'Combine',
            `= ${formatDisplay(total)}`,
            total,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `dist:${fixed}:${tens}+${ones}`,
      };
    }

    // 2-digit x 2-digit distributive split: fixed * tens + fixed * ones
    const fTens = Math.floor(fixed / 10) * 10;
    const fOnes = fixed % 10;
    const p1 = mul(fromInt(fTens), tR);
    const p2 = mul(fromInt(fTens), oR);
    const p3 = mul(fromInt(fOnes), tR);
    const p4 = mul(fromInt(fOnes), oR);
    const sum1 = add(p1, p2);
    const sum2 = add(p3, p4);
    const total = add(sum1, sum2);

    return {
      id: 'distributive-split',
      name: 'Left-to-right split',
      summary: `Split into ${fTens} \u00d7 ${splitTarget} plus ${fOnes} \u00d7 ${splitTarget}.`,
      cognitiveCost: 4.4,
      steps: [
        step(
          'Split first factor',
          `(${fTens} \u00d7 ${splitTarget}) + (${fOnes} \u00d7 ${splitTarget})`,
          mul(fR, fromInt(splitTarget)),
          add(sum1, sum2),
          total,
        ),
        step(
          'Tens slice',
          `${fTens} \u00d7 ${splitTarget} = ${formatDisplay(p1)} + ${formatDisplay(p2)} = ${formatDisplay(sum1)}`,
          add(p1, p2),
          sum1,
          sum1,
        ),
        step(
          'Ones slice',
          `${fOnes} \u00d7 ${splitTarget} = ${formatDisplay(p3)} + ${formatDisplay(p4)} = ${formatDisplay(sum2)}`,
          add(p3, p4),
          sum2,
          sum2,
        ),
        step(
          'Sum slices',
          `${formatDisplay(sum1)} + ${formatDisplay(sum2)} = ${formatDisplay(total)}`,
          add(sum1, sum2),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `dist2:${fTens}+${fOnes}:${splitTarget}`,
    };
  },
};
