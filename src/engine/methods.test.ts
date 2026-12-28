import { describe, expect, it } from 'vitest';
import {
  generateClassicQuestion,
  generateForPattern,
  generateQuantSprintQuestion,
  makeCooldownBuffer,
  pushCooldown,
} from './generators';
import { getMethodsForQuestion } from './methods/registry';
import { div, eq, formatCanonical, fromDecimalString, fromFraction, fromInt, mul, sub } from './rational';
import { createSeededRng } from './rng';
import { DEFAULT_CLASSIC_BOUNDS, type Question } from './types';

function assertMethodValid(q: Question): void {
  const methods = getMethodsForQuestion(q, null, 3);
  expect(methods.length, `expected >=1 method for ${q.display}`).toBeGreaterThanOrEqual(1);

  for (const m of methods) {
    expect(eq(m.finalAnswer, q.answer), `${m.id} finalAnswer mismatch on ${q.display}`).toBe(true);
    expect(m.steps.length, `${m.id} has no steps on ${q.display}`).toBeGreaterThanOrEqual(1);

    for (const s of m.steps) {
      expect(
        eq(s.checkLeft, s.checkRight),
        `${m.id} step "${s.label}" (${s.expression}) invalid on ${q.display}: ${formatCanonical(s.checkLeft)} !== ${formatCanonical(s.checkRight)}`,
      ).toBe(true);
    }

    const last = m.steps[m.steps.length - 1]!;
    expect(
      eq(last.result, q.answer),
      `${m.id} last step result mismatch on ${q.display}: ${formatCanonical(last.result)} !== ${formatCanonical(q.answer)}`,
    ).toBe(true);
  }
}

describe('mental math method plugins (fuzz verification)', () => {
  it('fuzz-tests 250 randomized Classic and Quant problems with exact Rational checks', () => {
    const rng = createSeededRng(2026);
    let cd = makeCooldownBuffer();

    for (let i = 0; i < 125; i += 1) {
      const qc = generateClassicQuestion(DEFAULT_CLASSIC_BOUNDS, rng, cd);
      assertMethodValid(qc);
      cd = pushCooldown(cd, qc.canonicalKey);

      const qq = generateQuantSprintQuestion(rng, cd);
      assertMethodValid(qq);
      cd = pushCooldown(cd, qq.canonicalKey);
    }
  });

  it('chains missingOpInvert directly into arithmetic strategy plugins', () => {
    const q: Question = {
      id: 'mo-spec',
      canonicalKey: 'mul|missing_right|66/1|21/10|1386/10',
      mode: 'quant_sprint',
      op: 'mul',
      kind: 'missing_right',
      left: fromInt(66),
      right: fromDecimalString('2.1'),
      eqResult: fromDecimalString('138.6'),
      answer: fromDecimalString('2.1'),
      integerOnly: false,
      display: '66 \u00d7 ? = 138.6',
      acceptedForms: ['2.1'],
      patternTags: ['quant:missing_op'],
      primaryTag: 'quant:missing_op',
    };
    const methods = getMethodsForQuestion(q, null, 3);
    expect(methods.length).toBeGreaterThanOrEqual(2);
    // Must include full mental breakdown beyond just algebraic isolation
    expect(methods[0]!.steps.length).toBeGreaterThanOrEqual(2);
    assertMethodValid(q);

    // Also fuzz 60 generated missing-operand questions
    const rng = createSeededRng(31415);
    let cd = makeCooldownBuffer();
    for (let i = 0; i < 60; i += 1) {
      const mq = generateForPattern('quant:missing_op', rng, cd);
      assertMethodValid(mq);
      const ms = getMethodsForQuestion(mq, null, 3);
      expect(ms[0]!.steps.length).toBeGreaterThanOrEqual(2);
      cd = pushCooldown(cd, mq.canonicalKey);
    }
  });

  it('surfaces signature strategies for iconic brief examples', () => {
    const makeMul = (a: number, b: number): Question => {
      const prod = mul(fromInt(a), fromInt(b));
      return {
        id: `ex-${a}x${b}`,
        canonicalKey: `mul|standard|${a}/1|${b}/1|${prod.n}/1`,
        mode: 'classic',
        op: 'mul',
        kind: 'standard',
        left: fromInt(a),
        right: fromInt(b),
        eqResult: prod,
        answer: prod,
        integerOnly: true,
        display: `${a} \u00d7 ${b}`,
        acceptedForms: [formatCanonical(prod)],
        patternTags: ['mul:2x2_general'],
        primaryTag: 'mul:2x2_general',
      };
    };

    const m7x68 = getMethodsForQuestion(makeMul(7, 68), null, 3);
    expect(m7x68.some((m) => m.id === 'round-compensate')).toBe(true);
    expect(m7x68.some((m) => m.id === 'distributive-split')).toBe(true);

    const m47x53 = getMethodsForQuestion(makeMul(47, 53), null, 3);
    expect(m47x53[0]!.id).toBe('diff-of-squares');

    const m16x35 = getMethodsForQuestion(makeMul(16, 35), null, 3);
    expect(m16x35[0]!.id).toBe('halve-double');
  });

  it('does not apply reciprocal shortcut when dividing by an integer', () => {
    const q: Question = {
      id: 'dec-div-int',
      canonicalKey: 'div|decimal_op|3/2|3/1|1/2',
      mode: 'quant_sprint',
      op: 'div',
      kind: 'decimal_op',
      left: fromDecimalString('1.5'),
      right: fromInt(3),
      eqResult: fromDecimalString('0.5'),
      answer: fromDecimalString('0.5'),
      integerOnly: false,
      display: '1.5 \u00f7 3',
      acceptedForms: ['0.5', '.5', '1/2'],
      patternTags: ['quant:decimal_1dp'],
      primaryTag: 'quant:decimal_1dp',
    };
    const methods = getMethodsForQuestion(q, null, 3);
    expect(methods.some((m) => m.name === 'Multiply by reciprocal')).toBe(false);
    assertMethodValid(q);
  });

  it('ranks strategies sharply and prunes filler/circular cards', () => {
    const makeMul = (a: number, b: number): Question => {
      const prod = mul(fromInt(a), fromInt(b));
      return {
        id: `q-${a}x${b}`,
        canonicalKey: `mul|standard|${a}/1|${b}/1|${prod.n}/1`,
        mode: 'classic',
        op: 'mul',
        kind: 'standard',
        left: fromInt(a),
        right: fromInt(b),
        eqResult: prod,
        answer: prod,
        integerOnly: true,
        display: `${a} \u00d7 ${b}`,
        acceptedForms: [formatCanonical(prod)],
        patternTags: ['mul:2x2_general'],
        primaryTag: 'mul:2x2_general',
      };
    };

    // 8 x 87 should prefer round-up/split over triple doubling
    const m8x87 = getMethodsForQuestion(makeMul(8, 87), null, 3);
    expect(m8x87[0]!.id).not.toBe('halve-double');
    expect(['round-compensate', 'distributive-split']).toContain(m8x87[0]!.id);
    assertMethodValid(makeMul(8, 87));

    // 58 x 52 must NOT suggest worse factor pair 26 x 116
    const m58x52 = getMethodsForQuestion(makeMul(58, 52), null, 3);
    expect(m58x52.some((m) => m.steps.some((s) => s.expression.includes('26 \u00d7 116')))).toBe(false);
    assertMethodValid(makeMul(58, 52));

    // 846 / 9 must NOT show tautological Direct fact recall or Verify by multiplication
    const qDiv: Question = {
      id: 'q-846div9',
      canonicalKey: 'div|standard|846/1|9/1|94/1',
      mode: 'classic',
      op: 'div',
      kind: 'standard',
      left: fromInt(846),
      right: fromInt(9),
      eqResult: div(fromInt(846), fromInt(9)),
      answer: fromInt(94),
      integerOnly: true,
      display: '846 \u00f7 9',
      acceptedForms: ['94'],
      patternTags: ['div:by9'],
      primaryTag: 'div:by9',
    };
    const mDiv = getMethodsForQuestion(qDiv, null, 3);
    expect(mDiv.some((m) => m.id === 'direct-recall')).toBe(false);
    expect(mDiv.some((m) => m.id === 'inverse-check')).toBe(false);
    assertMethodValid(qDiv);

    // 14.25 - 15 should recommend Flip and negate
    const qNeg: Question = {
      id: 'q-neg-sub',
      canonicalKey: 'sub|decimal_op|57/4|15/1|-3/4',
      mode: 'quant_sprint',
      op: 'sub',
      kind: 'decimal_op',
      left: fromDecimalString('14.25'),
      right: fromInt(15),
      eqResult: sub(fromDecimalString('14.25'), fromInt(15)),
      answer: fromDecimalString('-0.75'),
      integerOnly: false,
      display: '14.25 \u2212 15',
      acceptedForms: ['-0.75', '-.75', '-3/4'],
      patternTags: ['quant:decimal_quarter'],
      primaryTag: 'quant:decimal_quarter',
    };
    const mNeg = getMethodsForQuestion(qNeg, null, 3);
    expect(mNeg[0]!.id).toBe('flip-negate-sub');
    assertMethodValid(qNeg);

    // 4/3 - 1/2 should not render redundant "5/6 = 5/6"
    const qFrac: Question = {
      id: 'q-frac-red',
      canonicalKey: 'sub|fraction_op|4/3|1/2|5/6',
      mode: 'quant_sprint',
      op: 'sub',
      kind: 'fraction_op',
      left: fromFraction(4, 3),
      right: fromFraction(1, 2),
      eqResult: fromFraction(5, 6),
      answer: fromFraction(5, 6),
      integerOnly: false,
      display: '4/3 \u2212 1/2',
      acceptedForms: ['5/6'],
      patternTags: ['quant:fraction_friendly'],
      primaryTag: 'quant:fraction_friendly',
    };
    const mFrac = getMethodsForQuestion(qFrac, null, 3);
    expect(mFrac[0]!.steps.some((s) => s.expression.includes('5/6 = 5/6'))).toBe(false);
    assertMethodValid(qFrac);

    // 110 - 91 shift-base grammar: "Subtract 1 from both numbers" (never "to both numbers")
    const qSub: Question = {
      id: 'q-sub-grammar',
      canonicalKey: 'sub|standard|110/1|91/1|19/1',
      mode: 'classic',
      op: 'sub',
      kind: 'standard',
      left: fromInt(110),
      right: fromInt(91),
      eqResult: fromInt(19),
      answer: fromInt(19),
      integerOnly: true,
      display: '110 \u2212 91',
      acceptedForms: ['19'],
      patternTags: ['sub:1borrow'],
      primaryTag: 'sub:1borrow',
    };
    const mSub = getMethodsForQuestion(qSub, null, 3);
    const shiftCard = mSub.find((m) => m.id === 'shift-base-sub');
    expect(shiftCard?.summary).toContain('Subtract 1 from both numbers');
    expect(shiftCard?.summary).not.toContain('Subtract 1 to');
    assertMethodValid(qSub);
  });
});
