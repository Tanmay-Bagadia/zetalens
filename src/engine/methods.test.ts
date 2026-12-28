import { describe, expect, it } from 'vitest';
import {
  generateClassicQuestion,
  generateForPattern,
  generateQuantSprintQuestion,
  makeCooldownBuffer,
  pushCooldown,
} from './generators';
import { getMethodsForQuestion } from './methods/registry';
import { eq, formatCanonical, fromDecimalString, fromInt, mul } from './rational';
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
});
