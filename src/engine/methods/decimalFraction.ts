import {
  add,
  decimalPlaces,
  div,
  eq,
  formatDisplay,
  fromFraction,
  fromInt,
  gcd,
  isInteger,
  makeRational,
  mul,
  pow10,
  sub,
  toFractionString,
  toSafeInt,
} from '../rational';
import type { Question, Rational } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

function fmtTerm(r: Rational, preferFraction = false): string {
  const s = formatDisplay(r, preferFraction);
  return r.n < 0n ? `(${s})` : s;
}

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
      const absOutN = outN < 0n ? -outN : outN;
      const alreadyReduced = gcd(absOutN, commonD) === 1n || commonD === 1n;
      const fracSteps = alreadyReduced
        ? [
            step(
              'Align & combine',
              `${ln}/${commonD} ${sym} ${rn}/${commonD} = ${formatDisplay(exact, true)}`,
              opEval(q.op, { n: ln, d: commonD }, { n: rn, d: commonD }),
              q.answer,
              q.answer,
            ),
          ]
        : [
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
          ];
      return {
        id: 'decimal-fraction-shortcut',
        name: 'Common denominator',
        summary: `Convert both fractions to denominator ${commonD.toString()}.`,
        cognitiveCost: 1.8,
        steps: fracSteps,
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `frac-lcm:${ln}${sym}${rn}/${commonD}`,
      };
    }

    // Decimal ops: prefer fraction rewrite when operand has friendly denominator (2,4,5,8)
    const lFriendly = [2n, 4n, 5n, 8n].includes(q.left.d);
    const rFriendly = [2n, 4n, 5n, 8n].includes(q.right.d);
    if (q.op === 'mul' && (lFriendly || rFriendly)) {
      const f = rFriendly ? q.right : q.left;
      const other = rFriendly ? q.left : q.right;
      const fracStr = toFractionString(f);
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

    if (q.op === 'div' && rFriendly && q.right.n !== 0n) {
      // Division by friendly decimal -> multiply by normalized reciprocal
      const recip = makeRational(q.right.d, q.right.n);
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
          `${fmtTerm(lScaled)} ${opSym} ${fmtTerm(rScaled)} = ${formatDisplay(intRes)}`,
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

export const flipNegateSubPlugin: MethodPlugin = {
  id: 'flip-negate-sub',
  name: 'Flip and negate',
  applies(q: Question): boolean {
    if (q.op !== 'sub') return false;
    if (q.kind !== 'standard' && q.kind !== 'decimal_op') return false;
    return q.left.n * q.right.d < q.right.n * q.left.d;
  },
  build(q: Question): MethodExplanation | null {
    const posDiff = sub(q.right, q.left);
    const negDiff = sub(fromInt(0), posDiff);
    const lStr = formatDisplay(q.left);
    const rStr = formatDisplay(q.right);
    return {
      id: 'flip-negate-sub',
      name: 'Flip and negate',
      summary: `Subtract the smaller number from the larger (${rStr} \u2212 ${lStr}), then apply the minus sign.`,
      cognitiveCost: 1.45,
      steps: [
        step(
          'Swap order',
          `\u2212(${rStr} \u2212 ${lStr}) = \u2212${formatDisplay(posDiff)}`,
          sub(q.left, q.right),
          negDiff,
          posDiff,
        ),
        step(
          'Apply minus sign',
          `= ${formatDisplay(negDiff)}`,
          negDiff,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `flip-sub:${rStr}-${lStr}`,
    };
  },
};

export const percentShortcutPlugin: MethodPlugin = {
  id: 'percent-shortcut',
  name: 'Percent benchmark split',
  applies(q: Question): boolean {
    return q.primaryTag === 'quant:percent' && q.op === 'mul';
  },
  build(q: Question): MethodExplanation | null {
    const base = q.right;
    const pct = mul(q.left, fromInt(100));
    const baseStr = formatDisplay(base);
    const pctStr = formatDisplay(pct);

    const tenPct = div(base, fromInt(10));
    const fivePct = div(tenPct, fromInt(2));
    const pctInt = toSafeInt(pct);

    if (eq(pct, fromFraction(25, 2))) {
      const res = div(base, fromInt(8));
      return {
        id: 'percent-shortcut',
        name: '12.5% = divide by 8',
        summary: `Convert 12.5% to 1/8 and divide ${baseStr} by 8.`,
        cognitiveCost: 1.4,
        steps: [
          step(
            'Use fraction 1/8',
            `${baseStr} \u00f7 8 = ${formatDisplay(res)}`,
            div(base, fromInt(8)),
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-12.5:${baseStr}`,
      };
    }

    if (pctInt === 25) {
      const res = div(base, fromInt(4));
      return {
        id: 'percent-shortcut',
        name: '25% = divide by 4',
        summary: `Quarter ${baseStr} by halving twice.`,
        cognitiveCost: 1.35,
        steps: [
          step('Use fraction 1/4', `${baseStr} \u00f7 4 = ${formatDisplay(res)}`, res, q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-25:${baseStr}`,
      };
    }

    if (pctInt === 75) {
      const quarter = div(base, fromInt(4));
      const res = mul(quarter, fromInt(3));
      return {
        id: 'percent-shortcut',
        name: '75% = three quarters',
        summary: `Divide ${baseStr} by 4, then multiply by 3.`,
        cognitiveCost: 1.5,
        steps: [
          step('Find 25%', `${baseStr} \u00f7 4 = ${formatDisplay(quarter)}`, div(base, fromInt(4)), quarter, quarter),
          step('Multiply by 3', `${formatDisplay(quarter)} \u00d7 3 = ${formatDisplay(res)}`, mul(quarter, fromInt(3)), q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-75:${baseStr}`,
      };
    }

    if (pctInt === 20) {
      const res = div(base, fromInt(5));
      return {
        id: 'percent-shortcut',
        name: '20% = divide by 5',
        summary: `Divide ${baseStr} by 5 (or double 10%).`,
        cognitiveCost: 1.35,
        steps: [
          step('Use fraction 1/5', `${baseStr} \u00f7 5 = ${formatDisplay(res)}`, res, q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-20:${baseStr}`,
      };
    }

    if (pctInt === 15) {
      const res = add(tenPct, fivePct);
      return {
        id: 'percent-shortcut',
        name: '10% + 5% split',
        summary: `Find 10% (${formatDisplay(tenPct)}), halve it for 5% (${formatDisplay(fivePct)}), and add.`,
        cognitiveCost: 1.45,
        steps: [
          step('Find 10%', `${baseStr} \u00f7 10 = ${formatDisplay(tenPct)}`, div(base, fromInt(10)), tenPct, tenPct),
          step('Halve for 5%', `${formatDisplay(tenPct)} \u00f7 2 = ${formatDisplay(fivePct)}`, div(tenPct, fromInt(2)), fivePct, fivePct),
          step('Add together', `${formatDisplay(tenPct)} + ${formatDisplay(fivePct)} = ${formatDisplay(res)}`, add(tenPct, fivePct), q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-15:${baseStr}`,
      };
    }

    if (pctInt === 35) {
      const thirty = mul(tenPct, fromInt(3));
      const res = add(thirty, fivePct);
      return {
        id: 'percent-shortcut',
        name: '30% + 5% split',
        summary: `Take 3 \u00d7 10% plus half of 10%.`,
        cognitiveCost: 1.6,
        steps: [
          step('Find 30%', `3 \u00d7 ${formatDisplay(tenPct)} = ${formatDisplay(thirty)}`, mul(tenPct, fromInt(3)), thirty, thirty),
          step('Add 5%', `${formatDisplay(thirty)} + ${formatDisplay(fivePct)} = ${formatDisplay(res)}`, add(thirty, fivePct), q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-35:${baseStr}`,
      };
    }

    if (pctInt === 45) {
      const fifty = div(base, fromInt(2));
      const res = sub(fifty, fivePct);
      return {
        id: 'percent-shortcut',
        name: '50% \u2212 5% split',
        summary: `Halve ${baseStr}, then subtract 5%.`,
        cognitiveCost: 1.55,
        steps: [
          step('Find 50%', `${baseStr} \u00f7 2 = ${formatDisplay(fifty)}`, div(base, fromInt(2)), fifty, fifty),
          step('Subtract 5%', `${formatDisplay(fifty)} \u2212 ${formatDisplay(fivePct)} = ${formatDisplay(res)}`, sub(fifty, fivePct), q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-45:${baseStr}`,
      };
    }

    if (pctInt === 120) {
      const twenty = div(base, fromInt(5));
      const res = add(base, twenty);
      return {
        id: 'percent-shortcut',
        name: '100% + 20% split',
        summary: `Add one fifth of ${baseStr} to itself.`,
        cognitiveCost: 1.45,
        steps: [
          step('Find 20%', `${baseStr} \u00f7 5 = ${formatDisplay(twenty)}`, div(base, fromInt(5)), twenty, twenty),
          step('Add to base', `${baseStr} + ${formatDisplay(twenty)} = ${formatDisplay(res)}`, add(base, twenty), q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-120:${baseStr}`,
      };
    }

    if (pctInt === 5) {
      const res = div(tenPct, fromInt(2));
      return {
        id: 'percent-shortcut',
        name: 'Half of 10%',
        summary: `Shift decimal left once, then halve.`,
        cognitiveCost: 1.4,
        steps: [
          step('Find 10%', `${baseStr} \u00f7 10 = ${formatDisplay(tenPct)}`, div(base, fromInt(10)), tenPct, tenPct),
          step('Halve', `${formatDisplay(tenPct)} \u00f7 2 = ${formatDisplay(res)}`, res, q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-5:${baseStr}`,
      };
    }

    if (pctInt === 10) {
      return {
        id: 'percent-shortcut',
        name: 'Shift decimal left',
        summary: `Divide ${baseStr} by 10.`,
        cognitiveCost: 1.2,
        steps: [
          step('Divide by 10', `${baseStr} \u00f7 10 = ${formatDisplay(tenPct)}`, tenPct, q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-10:${baseStr}`,
      };
    }

    if (pctInt !== null && pctInt % 10 === 0) {
      const k = pctInt / 10;
      const res = mul(tenPct, fromInt(k));
      return {
        id: 'percent-shortcut',
        name: `${k} \u00d7 10%`,
        summary: `Take 10% (${formatDisplay(tenPct)}) and multiply by ${k}.`,
        cognitiveCost: 1.45,
        steps: [
          step('Find 10%', `${baseStr} \u00f7 10 = ${formatDisplay(tenPct)}`, div(base, fromInt(10)), tenPct, tenPct),
          step(`Multiply by ${k}`, `${formatDisplay(tenPct)} \u00d7 ${k} = ${formatDisplay(res)}`, res, q.answer, q.answer),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pct-k10:${pctInt}:${baseStr}`,
      };
    }

    return {
      id: 'percent-shortcut',
      name: 'Fraction form',
      summary: `Rewrite ${pctStr}% as ${toFractionString(q.left)} and multiply.`,
      cognitiveCost: 2.0,
      steps: [
        step('Convert to fraction', `${baseStr} \u00d7 ${toFractionString(q.left)} = ${formatDisplay(q.answer)}`, mul(q.left, base), q.answer, q.answer),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `pct-frac:${pctStr}:${baseStr}`,
    };
  },
};

export const placeValuePlugin: MethodPlugin = {
  id: 'place-value-cancel',
  name: 'Cancel powers of 10',
  applies(q: Question): boolean {
    return q.primaryTag === 'quant:place_value' && q.kind === 'decimal_op';
  },
  build(q: Question): MethodExplanation | null {
    if (q.op === 'mul') {
      const decLeft = !isInteger(q.left);
      const decSide = decLeft ? q.left : q.right;
      const intSide = decLeft ? q.right : q.left;
      const dp = decimalPlaces(decSide) ?? 0;
      if (dp === 0) return null;
      const factor = fromInt(pow10(dp));
      const newDec = mul(decSide, factor);
      const newInt = div(intSide, factor);
      const res = mul(newDec, newInt);
      return {
        id: 'place-value-cancel',
        name: 'Shift decimal & cancel zeros',
        summary: `Multiply one factor by ${formatDisplay(factor)} and divide the other by ${formatDisplay(factor)}.`,
        cognitiveCost: 1.45,
        steps: [
          step(
            'Balance powers of 10',
            `${formatDisplay(q.left)} \u00d7 ${formatDisplay(q.right)} = ${formatDisplay(newDec)} \u00d7 ${formatDisplay(newInt)}`,
            mul(q.left, q.right),
            res,
            res,
          ),
          step(
            'Multiply',
            `= ${formatDisplay(res)}`,
            res,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pv-mul:${formatDisplay(newDec)}x${formatDisplay(newInt)}`,
      };
    }

    if (q.op === 'div') {
      const lp = decimalPlaces(q.left) ?? 0;
      const rp = decimalPlaces(q.right) ?? 0;
      const maxP = Math.max(lp, rp);
      if (maxP === 0) return null;
      const scale = fromInt(pow10(maxP));
      const nl = mul(q.left, scale);
      const nr = mul(q.right, scale);
      const res = div(nl, nr);
      return {
        id: 'place-value-cancel',
        name: 'Scale both terms',
        summary: `Multiply dividend and divisor by ${formatDisplay(scale)} to divide integers.`,
        cognitiveCost: 1.45,
        steps: [
          step(
            'Clear decimals',
            `${formatDisplay(q.left)} \u00f7 ${formatDisplay(q.right)} = ${formatDisplay(nl)} \u00f7 ${formatDisplay(nr)}`,
            div(q.left, q.right),
            res,
            res,
          ),
          step(
            'Divide',
            `= ${formatDisplay(res)}`,
            res,
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `pv-div:${formatDisplay(nl)}/${formatDisplay(nr)}`,
      };
    }

    return null;
  },
};
