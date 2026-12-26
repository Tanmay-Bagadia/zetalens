import { describe, expect, it } from 'vitest';
import {
  add,
  answersEqual,
  cmp,
  div,
  eq,
  formatCanonical,
  fromDecimalString,
  fromFraction,
  fromInt,
  isTerminatingDecimal,
  isValidAnswerPrefix,
  mul,
  parseUserAnswer,
  sub,
  toDecimalString,
} from './rational';

describe('rational exact arithmetic', () => {
  it('evaluates decimal arithmetic with zero float drift', () => {
    const a = fromDecimalString('0.1');
    const b = fromDecimalString('0.2');
    const c = fromDecimalString('0.3');
    expect(eq(add(a, b), c)).toBe(true);
    expect(formatCanonical(add(a, b))).toBe('0.3');

    const p = fromDecimalString('66');
    const q = fromDecimalString('2.1');
    expect(formatCanonical(mul(p, q))).toBe('138.6');
    expect(eq(div(fromDecimalString('138.6'), p), q)).toBe(true);
  });

  it('reduces fractions and normalizes signs', () => {
    const r = fromFraction(6, -8);
    expect(r.n).toBe(-3n);
    expect(r.d).toBe(4n);
    expect(toDecimalString(r)).toBe('-0.75');
    expect(eq(sub(fromFraction(3, 4), fromFraction(1, 2)), fromFraction(1, 4))).toBe(true);
  });

  it('detects terminating vs repeating decimals', () => {
    expect(isTerminatingDecimal(fromFraction(1, 8))).toBe(true);
    expect(toDecimalString(fromFraction(1, 8))).toBe('0.125');
    expect(isTerminatingDecimal(fromFraction(1, 3))).toBe(false);
    expect(toDecimalString(fromFraction(1, 3))).toBeNull();
    expect(formatCanonical(fromFraction(1, 3))).toBe('1/3');
  });

  it('matches equivalent canonical user inputs cleanly', () => {
    const half = fromFraction(1, 2);
    expect(answersEqual('.5', half, false)).toBe(true);
    expect(answersEqual('0.5', half, false)).toBe(true);
    expect(answersEqual('0.50', half, false)).toBe(true);
    expect(answersEqual('1/2', half, false)).toBe(true);
    expect(answersEqual('2/4', half, false)).toBe(true);
    expect(answersEqual('0.51', half, false)).toBe(false);
    expect(answersEqual('1/2', half, true)).toBe(false);

    const negQ = fromFraction(-1, 4);
    expect(answersEqual('−.25', negQ, false)).toBe(true);
    expect(answersEqual('-0.25', negQ, false)).toBe(true);
    expect(answersEqual('-1/4', negQ, false)).toBe(true);

    expect(parseUserAnswer('.', false)).toBeNull();
    expect(parseUserAnswer('-', false)).toBeNull();
    expect(parseUserAnswer('1.', false)).toBeNull();
    expect(parseUserAnswer('1/0', false)).toBeNull();
    expect(cmp(fromInt(3), fromFraction(7, 2))).toBe(-1);
  });

  it('validates answer prefixes without false positives', () => {
    expect(isValidAnswerPrefix('1', fromInt(144), true)).toBe(true);
    expect(isValidAnswerPrefix('14', fromInt(144), true)).toBe(true);
    expect(isValidAnswerPrefix('148', fromInt(144), true)).toBe(false);

    const half = fromFraction(1, 2);
    expect(isValidAnswerPrefix('0', half, false)).toBe(true);
    expect(isValidAnswerPrefix('0.', half, false)).toBe(true);
    expect(isValidAnswerPrefix('.', half, false)).toBe(true);
    expect(isValidAnswerPrefix('1/', half, false)).toBe(true);
    expect(isValidAnswerPrefix('2/', half, false)).toBe(true);
    expect(isValidAnswerPrefix('0.6', half, false)).toBe(false);
  });
});
