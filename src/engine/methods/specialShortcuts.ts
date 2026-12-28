import {
  add,
  div,
  eq,
  formatDisplay,
  fromInt,
  isInteger,
  mul,
  toSafeInt,
} from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const mul11Plugin: MethodPlugin = {
  id: 'mul-11',
  name: '×11 shift and add',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return false;
    return (a === 11 && b >= 12) || (b === 11 && a >= 12);
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;
    const n = a === 11 ? b : a;
    const nR = fromInt(n);
    const tenN = mul(nR, fromInt(10));
    const total = add(tenN, nR);
    return {
      id: 'mul-11',
      name: '\u00d711 shift and add',
      summary: `Compute 10 \u00d7 ${n}, then add ${n} once more.`,
      cognitiveCost: 1.55,
      steps: [
        step(
          'Multiply by 10',
          `10 \u00d7 ${n} = ${formatDisplay(tenN)}`,
          mul(nR, fromInt(10)),
          tenN,
          tenN,
        ),
        step(
          'Add original',
          `${formatDisplay(tenN)} + ${n} = ${formatDisplay(total)}`,
          add(tenN, nR),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `mul11:${n}`,
    };
  },
};

export const mul15Plugin: MethodPlugin = {
  id: 'mul-15',
  name: '×15 add half',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return false;
    return (a === 15 && b >= 6) || (b === 15 && a >= 6);
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;
    const n = a === 15 ? b : a;
    const nR = fromInt(n);
    const tenN = mul(nR, fromInt(10));
    const fiveN = div(tenN, fromInt(2));
    const total = add(tenN, fiveN);
    return {
      id: 'mul-15',
      name: '\u00d715 add half',
      summary: `Take 10 \u00d7 ${n} and add half of it (5 \u00d7 ${n}).`,
      cognitiveCost: 1.65,
      steps: [
        step(
          'Ten times',
          `10 \u00d7 ${n} = ${formatDisplay(tenN)}`,
          mul(nR, fromInt(10)),
          tenN,
          tenN,
        ),
        step(
          'Half of that',
          `${formatDisplay(tenN)} \u00f7 2 = ${formatDisplay(fiveN)}`,
          div(tenN, fromInt(2)),
          fiveN,
          fiveN,
        ),
        step(
          'Add together',
          `${formatDisplay(tenN)} + ${formatDisplay(fiveN)} = ${formatDisplay(total)}`,
          add(tenN, fiveN),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `mul15:${n}`,
    };
  },
};

export const div5Plugin: MethodPlugin = {
  id: 'div-5',
  name: '÷5 double and shift',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'div') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const n = toSafeInt(q.left);
    const d = toSafeInt(q.right);
    return d === 5 && n !== null && n >= 20;
  },
  build(q: Question): MethodExplanation | null {
    const n = toSafeInt(q.left);
    if (n === null) return null;
    const nR = fromInt(n);
    const doubled = mul(nR, fromInt(2));
    const shifted = div(doubled, fromInt(10));
    return {
      id: 'div-5',
      name: '\u00f75 double and shift',
      summary: `Double ${n}, then divide by 10.`,
      cognitiveCost: 1.6,
      steps: [
        step(
          'Double dividend',
          `${n} \u00d7 2 = ${formatDisplay(doubled)}`,
          mul(nR, fromInt(2)),
          doubled,
          doubled,
        ),
        step(
          'Divide by 10',
          `${formatDisplay(doubled)} \u00f7 10 = ${formatDisplay(shifted)}`,
          div(doubled, fromInt(10)),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `div5:${n}`,
    };
  },
};

export const squareShortcutPlugin: MethodPlugin = {
  id: 'square-shortcut',
  name: 'Squaring shortcut',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    if (!eq(q.left, q.right)) return false;
    const n = toSafeInt(q.left);
    return n !== null && n >= 13;
  },
  build(q: Question): MethodExplanation | null {
    const n = toSafeInt(q.left);
    if (n === null) return null;
    const nR = fromInt(n);

    if (n % 10 === 5) {
      const t = Math.floor(n / 10);
      const tR = fromInt(t);
      const tNext = fromInt(t + 1);
      const prefix = mul(tR, tNext);
      const hundreds = mul(prefix, fromInt(100));
      const total = add(hundreds, fromInt(25));
      return {
        id: 'square-shortcut',
        name: 'Ends-in-5 square',
        summary: `Multiply ${t} by ${t + 1}, then append 25.`,
        cognitiveCost: 1.4,
        steps: [
          step(
            'Tens trick',
            `${t} \u00d7 ${t + 1} = ${formatDisplay(prefix)}`,
            mul(tR, tNext),
            prefix,
            prefix,
          ),
          step(
            'Append 25',
            `${formatDisplay(hundreds)} + 25 = ${formatDisplay(total)}`,
            add(hundreds, fromInt(25)),
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `sq5:${n}`,
      };
    }

    // Nearest round ten identity: n^2 = (n - d)(n + d) + d^2
    const roundTen = Math.round(n / 10) * 10;
    const d = Math.abs(n - roundTen);
    const low = fromInt(n - d);
    const high = fromInt(n + d);
    const dR = fromInt(d);
    const prod = mul(low, high);
    const dSq = mul(dR, dR);
    const total = add(prod, dSq);
    return {
      id: 'square-shortcut',
      name: 'Round-ten square',
      summary: `Use ${n}\u00b2 = (${n - d} \u00d7 ${n + d}) + ${d}\u00b2.`,
      cognitiveCost: 1.7,
      steps: [
        step(
          'Shift to round ten',
          `(${n - d} \u00d7 ${n + d}) + ${d}\u00b2`,
          add(prod, dSq),
          mul(nR, nR),
          total,
        ),
        step(
          'Compute parts',
          `${formatDisplay(prod)} + ${formatDisplay(dSq)} = ${formatDisplay(total)}`,
          add(prod, dSq),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `sq10:${n}`,
    };
  },
};
