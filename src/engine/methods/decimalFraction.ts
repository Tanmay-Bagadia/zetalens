import {
  add,
  decimalPlaces,
  div,
  formatDisplay,
  fromInt,
  gcd,
  mul,
  pow10,
  sub,
  toFractionString,
} from '../rational';
import type { Question, Rational } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

function lcm(a: bigint, b: bigint): bigint {
  return (a / gcd(a, b)) * b;
}

function opEval(op: Question['op'], l: Rational, r: Rational): Rational {
  if (op === 'add') return add(l, r);
  if (op === 'sub') return sub(l, r);
  if (op === 'mul') return mul(l, r);
  return div(l, r);
}

export const decimalFractionPlugin: MethodPlugin = {
  id: 'decimal-fraction-shortcut',
  name: 'Fraction conversion',
  applies(q: Question): boolean {
    if (q.kind === 'decimal_op') return true;
    if (q.kind === 'fraction_op') return true;
    return false;
  },
  build(q: Question): MethodExplanation | null {
    if (q.kind === 'fraction_op') {
      if (q.op === 'mul') {
        const res = mul(q.left, q.right);
        const lFrac = toFractionString(q.left);
        const rFrac = toFractionString(q.right);
        // Cancel common denominator against integer operand cleanly
        const fracSide = q.left.d > 1n ? q.left : q.right;
        const intSide = q.left.d > 1n ? q.right : q.left;
        if (intSide.d === 1n && intSide.n % fracSide.d === 0n) {
          const reduced = div(intSide, fromInt(fracSide.d));
          const prod = mul(reduced, fromInt(fracSide.n));
          return {
            id: 'decimal-fraction-shortcut',
            name: 'Divide first, then multiply',
            summary: `Divide ${formatDisplay(intSide)} by ${fracSide.d.toString()} before multiplying by ${fracSide.n.toString()}.`,
            cognitiveCost: 1.5,
            steps: [
              step(
                'Cancel denominator',
                `${formatDisplay(intSide)} \u00f7 ${fracSide.d.toString()} = ${formatDisplay(reduced)}`,
                div(intSide, fromInt(fracSide.d)),
                reduced,
                reduced,
              ),
              step(
                'Multiply numerator',
                `${formatDisplay(reduced)} \u00d7 ${fracSide.n.toString()} = ${formatDisplay(prod, true)}`,
                mul(reduced, fromInt(fracSide.n)),
                q.answer,
                q.answer,
              ),
            ],
            finalAnswer: q.answer,
            patternKey: q.primaryTag,
            signature: `frac-cancel:${lFrac}:${rFrac}`,
          };
        }
        return {
          id: 'decimal-fraction-shortcut',
          name: 'Multiply tops and bottoms',
          summary: `Multiply numerators together and denominators together, then reduce.`,
          cognitiveCost: 2.2,
          steps: [
            step(
              'Multiply across',
              `(${q.left.n} \u00d7 ${q.right.n}) / (${q.left.d} \u00d7 ${q.right.d}) = ${formatDisplay(res, true)}`,
              mul(q.left, q.right),
              q.answer,
              q.answer,
            ),
          ],
          finalAnswer: q.answer,
          patternKey: q.primaryTag,
          signature: `frac-mul:${lFrac}:${rFrac}`,
        };
      }

      // Fraction add / sub via LCM common denominator
      const commonD = lcm(q.left.d, q.right.d);
      const ln = q.left.n * (commonD / q.left.d);
      const rn = q.right.n * (commonD / q.right.d);
      const outN = q.op === 'add' ? ln + rn : ln - rn;
      const sym = q.op === 'add' ? '+' : '\u2212';
      const combined = { n: outN, d: commonD };
      const exact = opEval(q.op, q.left, q.right);
      return {
        id: 'decimal-fraction-shortcut',
        name: 'Common denominator',
        summary: `Convert both fractions to denominator ${commonD.toString()}.`,
        cognitiveCost: 1.8,
        steps: [
          step(
            'Align denominators',
            `${ln}/${commonD} ${sym} ${rn}/${commonD}`,
            opEval(q.op, { n: ln, d: commonD }, { n: rn, d: commonD }),
            exact,
            exact,
          ),
          step(
            'Combine & reduce',
            `${combined.n}/${combined.d} = ${formatDisplay(exact, true)}`,
            exact,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `frac-lcm:${ln}${sym}${rn}/${commonD}`,
      };
    }

    // Decimal ops: prefer fraction rewrite when a operand has friendly denominator (2,4,5,8)
    const lFriendly = [2n, 4n, 5n, 8n].includes(q.left.d);
    const rFriendly = [2n, 4n, 5n, 8n].includes(q.right.d);
    if ((q.op === 'mul' || q.op === 'div') && (lFriendly || rFriendly)) {
      const f = rFriendly ? q.right : q.left;
      const other = rFriendly ? q.left : q.right;
      const fracStr = toFractionString(f);
      if (q.op === 'mul') {
        const divFirst = div(other, fromInt(f.d));
        const finalVal = mul(divFirst, fromInt(f.n));
        return {
          id: 'decimal-fraction-shortcut',
          name: 'Fraction shortcut',
          summary: `Replace ${formatDisplay(f)} with ${fracStr} and divide by ${f.d.toString()} first.`,
          cognitiveCost: 1.6,
          steps: [
            step(
              'Rewrite as fraction',
              `${formatDisplay(other)} \u00d7 ${fracStr}`,
              mul(q.left, q.right),
              finalVal,
              finalVal,
            ),
            step(
              'Divide by denominator',
              `${formatDisplay(other)} \u00f7 ${f.d.toString()} = ${formatDisplay(divFirst)}`,
              div(other, fromInt(f.d)),
              divFirst,
              divFirst,
            ),
            step(
              'Multiply by numerator',
              `${formatDisplay(divFirst)} \u00d7 ${f.n.toString()} = ${formatDisplay(finalVal)}`,
              mul(divFirst, fromInt(f.n)),
              q.answer,
              q.answer,
            ),
          ],
          finalAnswer: q.answer,
          patternKey: q.primaryTag,
          signature: `dec-frac-mul:${fracStr}:${formatDisplay(other)}`,
        };
      }
      // Division by friendly decimal -> multiply by reciprocal
      const recip = { n: q.right.d, d: q.right.n };
      const finalVal = mul(q.left, recip);
      return {
        id: 'decimal-fraction-shortcut',
        name: 'Multiply by reciprocal',
        summary: `Dividing by ${formatDisplay(q.right)} (${toFractionString(q.right)}) equals multiplying by ${toFractionString(recip)}.`,
        cognitiveCost: 1.7,
        steps: [
          step(
            'Flip divisor',
            `${formatDisplay(q.left)} \u00d7 ${toFractionString(recip)}`,
            div(q.left, q.right),
            finalVal,
            finalVal,
          ),
          step(
            'Evaluate',
            `= ${formatDisplay(finalVal)}`,
            finalVal,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `dec-recip:${formatDisplay(q.left)}:${toFractionString(recip)}`,
      };
    }

    return null;
  },
};

export const decimalScalePlugin: MethodPlugin = {
  id: 'decimal-scale-10',
  name: 'Scale to integers',
  applies(q: Question): boolean {
    if (q.kind !== 'decimal_op') return false;
    const lp = decimalPlaces(q.left);
    const rp = decimalPlaces(q.right);
    return lp !== null && rp !== null;
  },
  build(q: Question): MethodExplanation | null {
    const lp = decimalPlaces(q.left) ?? 0;
    const rp = decimalPlaces(q.right) ?? 0;
    const maxP = Math.max(lp, rp);
    const scaleFactor =
      q.op === 'mul'
        ? fromInt(pow10(lp + rp))
        : fromInt(pow10(maxP));
    const lScaled = q.op === 'mul' ? mul(q.left, fromInt(pow10(lp))) : mul(q.left, fromInt(pow10(maxP)));
    const rScaled = q.op === 'mul' ? mul(q.right, fromInt(pow10(rp))) : mul(q.right, fromInt(pow10(maxP)));
    const intRes = opEval(q.op, lScaled, rScaled);
    const unscaled = q.op === 'div' ? intRes : div(intRes, scaleFactor);
    const opSym = q.op === 'add' ? '+' : q.op === 'sub' ? '\u2212' : q.op === 'mul' ? '\u00d7' : '\u00f7';

    return {
      id: 'decimal-scale-10',
      name: 'Scale to integers',
      summary:
        q.op === 'div'
          ? `Multiply both terms by ${formatDisplay(scaleFactor)} to clear decimals.`
          : `Clear decimals using \u00d7${formatDisplay(scaleFactor)}, compute in integers, then shift back.`,
      cognitiveCost: 2.1,
      steps: [
        step(
          'Clear decimals',
          `${formatDisplay(lScaled)} ${opSym} ${formatDisplay(rScaled)} = ${formatDisplay(intRes)}`,
          opEval(q.op, lScaled, rScaled),
          intRes,
          intRes,
        ),
        step(
          q.op === 'div' ? 'Quotient unchanged' : 'Shift decimal back',
          q.op === 'div'
            ? `= ${formatDisplay(unscaled)}`
            : `${formatDisplay(intRes)} \u00f7 ${formatDisplay(scaleFactor)} = ${formatDisplay(unscaled)}`,
          unscaled,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `dec-scale:${formatDisplay(lScaled)}${opSym}${formatDisplay(rScaled)}`,
    };
  },
};
