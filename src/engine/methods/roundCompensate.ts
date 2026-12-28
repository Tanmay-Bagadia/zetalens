import { add, formatDisplay, fromInt, isInteger, mul, sub, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

function nearestUpperTen(n: number): number {
  const rem = n % 10;
  return rem === 0 ? n : n + (10 - rem);
}

export const roundCompensatePlugin: MethodPlugin = {
  id: 'round-compensate',
  name: 'Round and compensate',
  applies(q: Question): boolean {
    if (q.kind !== 'standard') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= 0 || b <= 0) return false;
    if (q.op === 'mul') {
      const target = Math.max(a, b);
      const rem = target % 10;
      return target >= 17 && (rem >= 6 || rem <= 2);
    }
    if (q.op === 'add') {
      const ra = a % 10;
      const rb = b % 10;
      return (a >= 16 && ra >= 6) || (b >= 16 && rb >= 6);
    }
    return false;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;

    if (q.op === 'mul') {
      // Pick the operand closest to a multiple of 10 (prefer overshoot like 68 -> 70 - 2)
      const candidates: Array<{ fixed: number; target: number; rounded: number; diff: number }> = [];
      for (const [fixed, target] of [[a, b], [b, a]] as const) {
        if (target < 12) continue;
        const up = nearestUpperTen(target);
        const down = Math.floor(target / 10) * 10;
        if (up !== target && up - target <= 4) {
          candidates.push({ fixed, target, rounded: up, diff: up - target });
        }
        if (down !== target && down >= 10 && target - down <= 2) {
          candidates.push({ fixed, target, rounded: down, diff: down - target }); // negative diff means add back
        }
      }
      if (candidates.length === 0) return null;
      candidates.sort((x, y) => Math.abs(x.diff) - Math.abs(y.diff) || x.fixed - y.fixed);
      const best = candidates[0]!;
      const fR = fromInt(best.fixed);
      const rR = fromInt(best.rounded);
      const absDiffR = fromInt(Math.abs(best.diff));
      const base = mul(fR, rR);
      const adj = mul(fR, absDiffR);
      const isOvershoot = best.diff > 0;
      const total = isOvershoot ? sub(base, adj) : add(base, adj);
      const opSym = isOvershoot ? '\u2212' : '+';
      const cost =
        best.fixed <= 12 && Math.abs(best.diff) <= 2 ? 1.85 :
          best.fixed <= 12 && Math.abs(best.diff) <= 3 ? 2.15 : 3.6;

      return {
        id: 'round-compensate',
        name: isOvershoot ? 'Round up and subtract' : 'Round down and add',
        summary: `Round ${best.target} to ${best.rounded}, then adjust by ${best.fixed} \u00d7 ${Math.abs(best.diff)}.`,
        cognitiveCost: cost,
        steps: [
          step(
            'Rewrite near ten',
            `(${best.fixed} \u00d7 ${best.rounded}) ${opSym} (${best.fixed} \u00d7 ${Math.abs(best.diff)})`,
            mul(fR, fromInt(best.target)),
            total,
            total,
          ),
          step(
            'Anchor products',
            `${formatDisplay(base)} ${opSym} ${formatDisplay(adj)}`,
            isOvershoot ? sub(base, adj) : add(base, adj),
            total,
            total,
          ),
          step(
            'Adjust',
            `= ${formatDisplay(total)}`,
            total,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `rc-mul:${best.fixed}:${best.rounded}:${best.diff}`,
      };
    }

    // Addition round-and-compensate (e.g. 68 + 57 -> 70 + 57 - 2)
    const aDist = a % 10 >= 6 ? 10 - (a % 10) : 99;
    const bDist = b % 10 >= 6 ? 10 - (b % 10) : 99;
    const useA = aDist <= bDist;
    const target = useA ? a : b;
    const other = useA ? b : a;
    const delta = useA ? aDist : bDist;
    if (delta > 4) return null;

    const rounded = target + delta;
    const intermediate = add(fromInt(rounded), fromInt(other));
    const total = sub(intermediate, fromInt(delta));
    return {
      id: 'round-compensate',
      name: 'Round and adjust',
      summary: `Bump ${target} up by ${delta} to ${rounded}, then subtract ${delta}.`,
      cognitiveCost: delta <= 2 ? 1.8 : 2.3,
      steps: [
        step(
          'Round up',
          `(${rounded} + ${other}) \u2212 ${delta}`,
          add(fromInt(target), fromInt(other)),
          total,
          total,
        ),
        step(
          'Add anchor',
          `${formatDisplay(intermediate)} \u2212 ${delta}`,
          sub(intermediate, fromInt(delta)),
          total,
          total,
        ),
        step(
          'Compensate',
          `= ${formatDisplay(total)}`,
          total,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `rc-add:${rounded}:${other}:-${delta}`,
    };
  },
};
