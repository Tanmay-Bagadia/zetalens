import { add, formatDisplay, fromInt, isInteger, sub, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const addUpSubtractPlugin: MethodPlugin = {
  id: 'add-up-sub',
  name: 'Add-up complement',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'sub') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    return a !== null && b !== null && a > b && a >= 15;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= b) return null;

    // Choose a friendly bridge between b and a (prefer 100 if b < 100 < a, else next multiple of 10)
    const bridge = b < 100 && a > 100 ? 100 : Math.ceil((b + 1) / 10) * 10;
    if (bridge >= a) {
      const diff = sub(fromInt(a), fromInt(b));
      return {
        id: 'add-up-sub',
        name: 'Count up',
        summary: `Ask what you add to ${b} to reach ${a}.`,
        cognitiveCost: 1.9,
        steps: [
          step(
            'Complement',
            `${b} + ${formatDisplay(diff)} = ${a}`,
            add(fromInt(b), diff),
            fromInt(a),
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `addup-direct:${b}:${a}`,
      };
    }

    const hop1 = sub(fromInt(bridge), fromInt(b));
    const hop2 = sub(fromInt(a), fromInt(bridge));
    const total = add(hop1, hop2);
    return {
      id: 'add-up-sub',
      name: 'Add-up complement',
      summary: `Bridge from ${b} up to ${bridge}, then to ${a}.`,
      cognitiveCost: bridge === 100 ? 1.7 : 2.1,
      steps: [
        step(
          'Hop to anchor',
          `${b} \u2192 ${bridge} (+${formatDisplay(hop1)})`,
          add(fromInt(b), hop1),
          fromInt(bridge),
          hop1,
        ),
        step(
          'Finish jump',
          `${bridge} \u2192 ${a} (+${formatDisplay(hop2)})`,
          add(fromInt(bridge), hop2),
          fromInt(a),
          hop2,
        ),
        step(
          'Sum hops',
          `${formatDisplay(hop1)} + ${formatDisplay(hop2)} = ${formatDisplay(total)}`,
          add(hop1, hop2),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `addup:${b}:${bridge}:${a}`,
    };
  },
};
