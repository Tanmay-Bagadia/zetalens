import { add, formatDisplay, fromInt, isInteger, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const placeValueAddPlugin: MethodPlugin = {
  id: 'place-value-add',
  name: 'Left-to-right place value',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'add') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    return a !== null && b !== null && a >= 10 && b >= 10;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;

    const aTens = Math.floor(a / 10) * 10;
    const aOnes = a % 10;
    const bTens = Math.floor(b / 10) * 10;
    const bOnes = b % 10;

    const tensSum = add(fromInt(aTens), fromInt(bTens));
    const onesSum = add(fromInt(aOnes), fromInt(bOnes));
    const total = add(tensSum, onesSum);

    return {
      id: 'place-value-add',
      name: 'Left-to-right place value',
      summary: `Add tens first (${aTens} + ${bTens}), then ones (${aOnes} + ${bOnes}).`,
      cognitiveCost: 2.0,
      steps: [
        step(
          'Add tens',
          `${aTens} + ${bTens} = ${formatDisplay(tensSum)}`,
          add(fromInt(aTens), fromInt(bTens)),
          tensSum,
          tensSum,
        ),
        step(
          'Add ones',
          `${aOnes} + ${bOnes} = ${formatDisplay(onesSum)}`,
          add(fromInt(aOnes), fromInt(bOnes)),
          onesSum,
          onesSum,
        ),
        step(
          'Combine',
          `${formatDisplay(tensSum)} + ${formatDisplay(onesSum)} = ${formatDisplay(total)}`,
          add(tensSum, onesSum),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `pv-add:${aTens}+${bTens}:${aOnes}+${bOnes}`,
    };
  },
};

export const runningSumAddPlugin: MethodPlugin = {
  id: 'running-sum-add',
  name: 'Keep one whole',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'add') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    return a !== null && b !== null && Math.min(a, b) >= 11;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;

    const [anchor, split] = a >= b ? [a, b] : [b, a];
    const tens = Math.floor(split / 10) * 10;
    const ones = split % 10;
    const mid = add(fromInt(anchor), fromInt(tens));
    const total = add(mid, fromInt(ones));
    return {
      id: 'running-sum-add',
      name: 'Keep one whole',
      summary: `Hold ${anchor}, jump +${tens}, then +${ones}.`,
      cognitiveCost: 2.15,
      steps: [
        step(
          'Jump tens',
          `${anchor} + ${tens} = ${formatDisplay(mid)}`,
          add(fromInt(anchor), fromInt(tens)),
          mid,
          mid,
        ),
        step(
          'Add ones',
          `${formatDisplay(mid)} + ${ones} = ${formatDisplay(total)}`,
          add(mid, fromInt(ones)),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `run-add:${anchor}:${tens}:${ones}`,
    };
  },
};
