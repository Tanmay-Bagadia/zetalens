import { add, formatDisplay, fromInt, isInteger, sub, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const shiftBaseSubtractPlugin: MethodPlugin = {
  id: 'shift-base-sub',
  name: 'Shift to friendly base',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'sub') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= b || b < 10) return false;
    return b % 10 !== 0;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= b) return null;

    const rem = b % 10;
    const shift = rem >= 5 ? 10 - rem : -rem; // e.g. 68 -> +2 (70), 62 -> -2 (60)
    const sa = a + shift;
    const sb = b + shift;
    const diff = sub(fromInt(sa), fromInt(sb));
    const shiftLabel = shift > 0 ? `Add ${shift} to` : `Subtract ${Math.abs(shift)} from`;

    return {
      id: 'shift-base-sub',
      name: 'Shift to friendly base',
      summary: `${shiftLabel} both numbers to make the subtrahend a round ten (${sb}).`,
      cognitiveCost: Math.abs(shift) <= 3 ? 1.85 : 2.35,
      steps: [
        step(
          'Shift both equally',
          `${a} \u2212 ${b} = ${sa} \u2212 ${sb}`,
          sub(fromInt(a), fromInt(b)),
          diff,
          diff,
        ),
        step(
          'Clean subtraction',
          `${sa} \u2212 ${sb} = ${formatDisplay(diff)}`,
          diff,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `shift-sub:${sa}:${sb}`,
    };
  },
};

export const placeValueSubPlugin: MethodPlugin = {
  id: 'split-sub',
  name: 'Subtract tens then ones',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'sub') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    return a !== null && b !== null && a > b && b >= 11;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= b) return null;

    const tens = Math.floor(b / 10) * 10;
    const ones = b % 10;
    const mid = sub(fromInt(a), fromInt(tens));
    const total = sub(mid, fromInt(ones));
    return {
      id: 'split-sub',
      name: 'Subtract tens then ones',
      summary: `Take away ${tens}, then take away ${ones}.`,
      cognitiveCost: 2.25,
      steps: [
        step(
          'Subtract tens',
          `${a} \u2212 ${tens} = ${formatDisplay(mid)}`,
          sub(fromInt(a), fromInt(tens)),
          mid,
          mid,
        ),
        step(
          'Subtract ones',
          `${formatDisplay(mid)} \u2212 ${ones} = ${formatDisplay(total)}`,
          add(total, fromInt(ones)),
          mid,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `split-sub:${a}-${tens}-${ones}`,
    };
  },
};
