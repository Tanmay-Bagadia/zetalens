import { div, formatDisplay, fromInt, isInteger, mul, toSafeInt } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

export const halveDoublePlugin: MethodPlugin = {
  id: 'halve-double',
  name: 'Halving and doubling',
  applies(q: Question): boolean {
    if (q.kind !== 'standard' || q.op !== 'mul') return false;
    if (!isInteger(q.left) || !isInteger(q.right)) return false;
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null || a <= 1 || b <= 1) return false;
    // Applies when one is even and the other ends in 5, or power-of-two doubling helps (x4, x8)
    const evenEnds5 = (a % 2 === 0 && b % 5 === 0) || (b % 2 === 0 && a % 5 === 0);
    const pow2 = [4, 8, 16].includes(a) || [4, 8, 16].includes(b);
    const bothEven = a % 2 === 0 && b % 2 === 0 && Math.min(a, b) >= 4;
    return evenEnds5 || pow2 || bothEven;
  },
  build(q: Question): MethodExplanation | null {
    const a = toSafeInt(q.left);
    const b = toSafeInt(q.right);
    if (a === null || b === null) return null;

    // Prefer halving an even factor and doubling a factor ending in 5
    const aFive = a % 5 === 0 && b % 2 === 0;
    const bFive = b % 5 === 0 && a % 2 === 0;
    if (aFive || bFive) {
      let half = aFive ? b : a;
      let dbl = aFive ? a : b;
      const steps = [];
      let iter = 0;
      while (half % 2 === 0 && dbl % 10 !== 0 && iter < 3) {
        const nextHalf = half / 2;
        const nextDbl = dbl * 2;
        steps.push(
          step(
            iter === 0 ? 'Halve and double' : 'Repeat',
            `${half} \u00d7 ${dbl} = ${nextHalf} \u00d7 ${nextDbl}`,
            mul(fromInt(half), fromInt(dbl)),
            mul(fromInt(nextHalf), fromInt(nextDbl)),
            mul(fromInt(nextHalf), fromInt(nextDbl)),
          ),
        );
        half = nextHalf;
        dbl = nextDbl;
        iter += 1;
      }
      if (steps.length > 0) {
        const finalProd = mul(fromInt(half), fromInt(dbl));
        steps.push(step('Multiply', `${half} \u00d7 ${dbl} = ${formatDisplay(finalProd)}`, finalProd, q.answer, q.answer));
        return {
          id: 'halve-double',
          name: 'Halving and doubling',
          summary: `Shift factors of 2 into the multiple of 5 to create clean tens.`,
          cognitiveCost: 1.6,
          steps,
          finalAnswer: q.answer,
          patternKey: q.primaryTag,
          signature: `hd:${half}:${dbl}`,
        };
      }
    }

    // Power-of-two repeated doubling (e.g. x4 = double twice, x8 = double 3x)
    const powFactor = [4, 8].includes(a) ? a : [4, 8].includes(b) ? b : null;
    if (powFactor !== null) {
      const other = powFactor === a ? b : a;
      const doubles = powFactor === 4 ? 2 : 3;
      const steps = [];
      let cur = fromInt(other);
      for (let i = 1; i <= doubles; i += 1) {
        const next = mul(cur, fromInt(2));
        steps.push(
          step(
            `Double ${i}`,
            `${formatDisplay(cur)} \u00d7 2 = ${formatDisplay(next)}`,
            mul(cur, fromInt(2)),
            next,
            next,
          ),
        );
        cur = next;
      }
      steps.push(step('Done', `${powFactor} \u00d7 ${other} = ${formatDisplay(cur)}`, cur, q.answer, q.answer));
      const cost = powFactor === 4 ? 2.0 : other >= 25 && other % 10 !== 0 ? 2.95 : 2.1;
      return {
        id: 'halve-double',
        name: `Double \u00d7${doubles}`,
        summary: `Replace \u00d7${powFactor} with ${doubles} fast doublings.`,
        cognitiveCost: cost,
        steps,
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `dbl:${powFactor}:${other}`,
      };
    }

    // General single halve-and-double: only when it actually simplifies one factor
    const halveA = a % 2 === 0 && (b % 2 !== 0 || a <= b);
    const halfVal = halveA ? a / 2 : b / 2;
    const dblVal = halveA ? b * 2 : a * 2;
    const simpler =
      halfVal <= 12 || halfVal % 10 === 0 || dblVal % 10 === 0 || dblVal % 5 === 0;
    if (!simpler) return null;
    const halfR = fromInt(halfVal);
    const dblR = fromInt(dblVal);
    const prod = mul(halfR, dblR);
    // Double-check exactness with div
    const check = mul(div(fromInt(halveA ? a : b), fromInt(2)), mul(fromInt(halveA ? b : a), fromInt(2)));
    return {
      id: 'halve-double',
      name: 'Halving and doubling',
      summary: `Halve ${halveA ? a : b} and double ${halveA ? b : a} into ${halfVal} \u00d7 ${dblVal}.`,
      cognitiveCost: 3.1,
      steps: [
        step(
          'Rebalance factors',
          `${a} \u00d7 ${b} = ${halfVal} \u00d7 ${dblVal}`,
          check,
          prod,
          prod,
        ),
        step('Compute', `= ${formatDisplay(prod)}`, prod, q.answer, q.answer),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `hd1:${halfVal}:${dblVal}`,
    };
  },
};
