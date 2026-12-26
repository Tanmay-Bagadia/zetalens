import type { Rational, SerializedRational } from './types';

export const ZERO: Rational = { n: 0n, d: 1n };
export const ONE: Rational = { n: 1n, d: 1n };

export function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

export function pow10(exp: number): bigint {
  let result = 1n;
  for (let i = 0; i < exp; i += 1) {
    result *= 10n;
  }
  return result;
}

export function makeRational(numerator: bigint, denominator: bigint): Rational {
  if (denominator === 0n) {
    throw new Error('Division by zero in Rational');
  }
  if (numerator === 0n) {
    return ZERO;
  }
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

export function fromInt(value: number | bigint): Rational {
  if (typeof value === 'bigint') {
    return { n: value, d: 1n };
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Expected safe integer, received ${String(value)}`);
  }
  return { n: BigInt(value), d: 1n };
}

export function fromFraction(n: number | bigint, d: number | bigint): Rational {
  const num = typeof n === 'bigint' ? n : BigInt(n);
  const den = typeof d === 'bigint' ? d : BigInt(d);
  if (typeof n === 'number' && !Number.isSafeInteger(n)) {
    throw new Error(`Numerator must be a safe integer: ${String(n)}`);
  }
  if (typeof d === 'number' && !Number.isSafeInteger(d)) {
    throw new Error(`Denominator must be a safe integer: ${String(d)}`);
  }
  return makeRational(num, den);
}

/** Exact decimal string parser using BigInt scaling (zero float evaluation). */
export function fromDecimalString(raw: string): Rational {
  const normalized = raw.trim().replace(/\u2212/g, '-');
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
    throw new Error(`Invalid decimal string: "${raw}"`);
  }
  let sign = 1n;
  let body = normalized;
  if (body.startsWith('-')) {
    sign = -1n;
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }
  const dotIdx = body.indexOf('.');
  if (dotIdx === -1) {
    return makeRational(sign * BigInt(body), 1n);
  }
  const intPart = body.slice(0, dotIdx);
  const fracPart = body.slice(dotIdx + 1);
  const digits = `${intPart}${fracPart}`;
  if (digits.length === 0) {
    throw new Error(`Invalid decimal string: "${raw}"`);
  }
  return makeRational(sign * BigInt(digits), pow10(fracPart.length));
}

export function serializeRational(r: Rational): SerializedRational {
  return { n: r.n.toString(), d: r.d.toString() };
}

export function deserializeRational(s: SerializedRational): Rational {
  return makeRational(BigInt(s.n), BigInt(s.d));
}

export function add(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function sub(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function mul(a: Rational, b: Rational): Rational {
  return makeRational(a.n * b.n, a.d * b.d);
}

export function div(a: Rational, b: Rational): Rational {
  if (b.n === 0n) {
    throw new Error('Division by zero in Rational.div');
  }
  return makeRational(a.n * b.d, a.d * b.n);
}

export function neg(a: Rational): Rational {
  if (a.n === 0n) return ZERO;
  return { n: -a.n, d: a.d };
}

export function abs(a: Rational): Rational {
  return a.n < 0n ? { n: -a.n, d: a.d } : a;
}

export function cmp(a: Rational, b: Rational): -1 | 0 | 1 {
  const lhs = a.n * b.d;
  const rhs = b.n * a.d;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

export function eq(a: Rational, b: Rational): boolean {
  return a.n === b.n && a.d === b.d;
}

export function isZero(a: Rational): boolean {
  return a.n === 0n;
}

export function isInteger(a: Rational): boolean {
  return a.d === 1n;
}

export function isNegative(a: Rational): boolean {
  return a.n < 0n;
}

export function toBigIntExact(a: Rational): bigint | null {
  return a.d === 1n ? a.n : null;
}

/** Safe integer conversion strictly for small UI/range inspection (never arithmetic). */
export function toSafeInt(a: Rational): number | null {
  if (a.d !== 1n) return null;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (a.n > max || a.n < -max) return null;
  return Number(a.n);
}

/** Exact decimal-place count if terminating, otherwise null. */
export function decimalPlaces(a: Rational): number | null {
  let d = a.d;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos += 1;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives += 1;
  }
  if (d !== 1n) return null;
  return twos > fives ? twos : fives;
}

export function isTerminatingDecimal(a: Rational): boolean {
  return decimalPlaces(a) !== null;
}

/** Converts a terminating Rational to an exact decimal string using BigInt long division. */
export function toDecimalString(a: Rational, maxPlaces = 6): string | null {
  const places = decimalPlaces(a);
  if (places === null || places > maxPlaces) return null;
  const negative = a.n < 0n;
  const absN = negative ? -a.n : a.n;
  const intPart = absN / a.d;
  let rem = absN % a.d;
  if (rem === 0n) {
    return `${negative ? '-' : ''}${intPart.toString()}`;
  }
  let frac = '';
  for (let i = 0; i < places; i += 1) {
    rem *= 10n;
    const digit = rem / a.d;
    rem %= a.d;
    frac += digit.toString();
  }
  return `${negative ? '-' : ''}${intPart.toString()}.${frac}`;
}

export function toFractionString(a: Rational): string {
  if (a.d === 1n) return a.n.toString();
  return `${a.n.toString()}/${a.d.toString()}`;
}

export function formatCanonical(a: Rational, preferFraction = false): string {
  if (a.d === 1n) return a.n.toString();
  if (preferFraction) return toFractionString(a);
  const dec = toDecimalString(a, 6);
  return dec ?? toFractionString(a);
}

/** Display string using proper Unicode minus U+2212. */
export function formatDisplay(a: Rational, preferFraction = false): string {
  return formatCanonical(a, preferFraction).replace(/-/g, '\u2212');
}

/** Parses user input string (integer, decimal with/without leading zero, or simple fraction) into exact Rational. */
export function parseUserAnswer(raw: string, integerOnly = false): Rational | null {
  const s = raw.trim().replace(/\u2212/g, '-');
  if (s.length === 0) return null;

  if (integerOnly) {
    if (!/^-?\d+$/.test(s)) return null;
    return makeRational(BigInt(s), 1n);
  }

  // Integer or decimal (forbid bare ".", "-", "-.", or trailing dot like "1.")
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) {
    try {
      return fromDecimalString(s);
    } catch {
      return null;
    }
  }

  // Simple fraction a/b (optional sign on numerator or denominator)
  const fracMatch = /^(-?\d+)\s*\/\s*(-?\d+)$/.exec(s);
  if (fracMatch) {
    const nStr = fracMatch[1];
    const dStr = fracMatch[2];
    if (nStr === undefined || dStr === undefined) return null;
    const d = BigInt(dStr);
    if (d === 0n) return null;
    return makeRational(BigInt(nStr), d);
  }

  return null;
}

export function answersEqual(raw: string, target: Rational, integerOnly = false): boolean {
  const parsed = parseUserAnswer(raw, integerOnly);
  if (parsed === null) return false;
  return eq(parsed, target);
}

/** Canonical string representations accepted for prefix checks & telemetry display. */
export function getAcceptedForms(target: Rational, integerOnly = false, preferFraction = false): string[] {
  if (integerOnly || target.d === 1n) {
    return [target.n.toString()];
  }
  const forms = new Set<string>();
  const dec = toDecimalString(target, 6);
  const frac = toFractionString(target);

  if (preferFraction) {
    forms.add(frac);
    if (dec !== null) forms.add(dec);
  } else {
    if (dec !== null) forms.add(dec);
    forms.add(frac);
  }

  if (dec !== null) {
    if (dec.startsWith('0.')) forms.add(dec.slice(1)); // ".5"
    if (dec.startsWith('-0.')) forms.add(`-${dec.slice(2)}`); // "-.5"
  }

  return [...forms];
}

/**
 * Returns true if `raw` is still a viable prefix of any accepted representation for `target`.
 * Used for true mistake detection during auto-advance so typing "0.5" or ".5" or "1/2" never false-flags.
 */
export function isValidAnswerPrefix(raw: string, target: Rational, integerOnly = false): boolean {
  const s = raw.trim().replace(/\u2212/g, '-');
  if (s.length === 0) return true;

  if (integerOnly) {
    return target.n.toString().startsWith(s);
  }

  const forms = getAcceptedForms(target, false);
  for (const form of forms) {
    if (form.startsWith(s)) return true;
  }

  // Allow user to type trailing zeros when target is exact decimal? No—exact match already fired before trailing zero.
  // Allow user starting a negative number or leading decimal dot cleanly when compatible.
  if (s === '-' && target.n < 0n) return true;
  if (s === '.' && target.n > 0n && target.n < target.d) return true;
  if (s === '-.' && target.n < 0n && -target.n < target.d) return true;
  if (s === '0' && target.n > 0n && target.n < target.d) return true;
  if (s === '-0' && target.n < 0n && -target.n < target.d) return true;
  if (s === '0.' && target.n > 0n && target.n < target.d) return true;
  if (s === '-0.' && target.n < 0n && -target.n < target.d) return true;

  // Allow typing an unreduced fraction prefix like "2/" when numerator divides cleanly into target
  const partialFrac = /^(-?\d+)\/(\d*)$/.exec(s);
  if (partialFrac) {
    const nStr = partialFrac[1];
    const dStr = partialFrac[2] ?? '';
    if (nStr !== undefined) {
      const nVal = BigInt(nStr);
      if (target.n !== 0n && nVal !== 0n && (nVal > 0n) === (target.n > 0n)) {
        const absN = nVal < 0n ? -nVal : nVal;
        const absTargetN = target.n < 0n ? -target.n : target.n;
        if (absN % absTargetN === 0n) {
          const factor = absN / absTargetN;
          const expectedDen = (target.d * factor).toString();
          if (expectedDen.startsWith(dStr)) return true;
        }
      }
    }
  }

  return false;
}

/** Exact integer square root for BigInt (floor). */
export function isqrt(value: bigint): bigint {
  if (value < 0n) throw new Error('isqrt of negative BigInt');
  if (value < 2n) return value;
  let x = value;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + value / x) >> 1n;
  }
  return x;
}

/** Exact modulo for integer Rational operands. */
export function intDigitsCount(value: bigint): number {
  const absV = value < 0n ? -value : value;
  return absV.toString().length;
}
