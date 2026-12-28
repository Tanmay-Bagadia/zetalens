import { describe, expect, it } from 'vitest';
import { DRILLABLE_PATTERNS } from './classifier';
import {
  COOLDOWN_SIZE,
  checkQuestionInvariant,
  generate80In8Question,
  generateClassicQuestion,
  generateForPattern,
  generateQuantSprintQuestion,
  makeCooldownBuffer,
  normalizeClassicBounds,
  pushCooldown,
} from './generators';
import { eq, isInteger, parseUserAnswer, toSafeInt } from './rational';
import { createSeededRng } from './rng';
import { DEFAULT_CLASSIC_BOUNDS } from './types';

describe('problem generators', () => {
  it('satisfies exact Classic Zetamac bounds and zero consecutive repeats', () => {
    const rng = createSeededRng(42);
    let cooldown = makeCooldownBuffer(COOLDOWN_SIZE);
    let prevKey = '';

    for (let i = 0; i < 400; i += 1) {
      const q = generateClassicQuestion(DEFAULT_CLASSIC_BOUNDS, rng, cooldown);
      expect(checkQuestionInvariant(q)).toBe(true);
      expect(isInteger(q.answer)).toBe(true);
      expect(q.canonicalKey).not.toBe(prevKey);

      const l = toSafeInt(q.left)!;
      const r = toSafeInt(q.right)!;
      const ans = toSafeInt(q.answer)!;

      if (q.op === 'add') {
        expect(l).toBeGreaterThanOrEqual(2);
        expect(l).toBeLessThanOrEqual(100);
        expect(r).toBeGreaterThanOrEqual(2);
        expect(r).toBeLessThanOrEqual(100);
      } else if (q.op === 'sub') {
        expect(ans).toBeGreaterThanOrEqual(2);
        expect(ans).toBeLessThanOrEqual(100);
        expect(r).toBeGreaterThanOrEqual(2);
        expect(r).toBeLessThanOrEqual(100);
      } else if (q.op === 'mul') {
        expect(Math.min(l, r)).toBeGreaterThanOrEqual(2);
        expect(Math.min(l, r)).toBeLessThanOrEqual(12);
        expect(Math.max(l, r)).toBeGreaterThanOrEqual(2);
        expect(Math.max(l, r)).toBeLessThanOrEqual(100);
      } else {
        expect(r).toBeGreaterThanOrEqual(2);
        expect(r).toBeLessThanOrEqual(12);
        expect(ans).toBeGreaterThanOrEqual(2);
        expect(ans).toBeLessThanOrEqual(100);
      }

      prevKey = q.canonicalKey;
      cooldown = pushCooldown(cooldown, q.canonicalKey);
    }
  });

  it('terminates safely on degenerate narrow custom ranges (hard retry cap)', () => {
    const rng = createSeededRng(7);
    const tinyBounds = {
      addMinA: 5,
      addMaxA: 5,
      addMinB: 5,
      addMaxB: 5,
      mulMinA: 3,
      mulMaxA: 3,
      mulMinB: 4,
      mulMaxB: 4,
      ops: ['add'] as const,
    };
    let cooldown = makeCooldownBuffer();
    for (let i = 0; i < 10; i += 1) {
      const q = generateClassicQuestion(tinyBounds, rng, cooldown);
      expect(checkQuestionInvariant(q)).toBe(true);
      expect(toSafeInt(q.answer)).toBe(10);
      cooldown = pushCooldown(cooldown, q.canonicalKey);
    }
  });

  it('generates valid Quant Sprint and 80-in-8 questions with 4 distinct choices', () => {
    const rng = createSeededRng(101);
    let cooldown = makeCooldownBuffer();
    for (let i = 0; i < 200; i += 1) {
      const qs = generateQuantSprintQuestion(rng, cooldown);
      expect(checkQuestionInvariant(qs)).toBe(true);
      cooldown = pushCooldown(cooldown, qs.canonicalKey);

      const q80 = generate80In8Question(rng, cooldown, true);
      expect(checkQuestionInvariant(q80)).toBe(true);
      expect(q80.choices).toHaveLength(4);
      const parsed = q80.choices!.map((c) => parseUserAnswer(c, q80.integerOnly)!);
      expect(parsed.every((p) => p !== null)).toBe(true);
      // Every choice distinct by Rational.eq and exactly one matches answer
      for (let a = 0; a < parsed.length; a += 1) {
        for (let b = a + 1; b < parsed.length; b += 1) {
          expect(eq(parsed[a]!, parsed[b]!)).toBe(false);
        }
      }
      expect(parsed.filter((p) => eq(p, q80.answer))).toHaveLength(1);
      cooldown = pushCooldown(cooldown, q80.canonicalKey);
    }
  });

  it('generates valid problems for every drillable pattern tag', () => {
    const rng = createSeededRng(999);
    for (const tag of DRILLABLE_PATTERNS) {
      let cooldown = makeCooldownBuffer();
      for (let i = 0; i < 8; i += 1) {
        const q = generateForPattern(tag, rng, cooldown);
        expect(checkQuestionInvariant(q), `invariant failed for ${tag}: ${q.display}`).toBe(true);
        expect(q.primaryTag).toBe(tag);
        cooldown = pushCooldown(cooldown, q.canonicalKey);
      }
    }
  });

  it('swaps reversed Classic bounds and clamps operands >= 1', () => {
    const normalized = normalizeClassicBounds({
      addMinA: 100,
      addMaxA: 2,
      addMinB: 0,
      addMaxB: 0,
      mulMinA: 12,
      mulMaxA: 3,
      mulMinB: 0,
      mulMaxB: 50,
      ops: ['add', 'mul'],
    });
    expect(normalized.addMinA).toBe(2);
    expect(normalized.addMaxA).toBe(100);
    expect(normalized.addMinB).toBe(1);
    expect(normalized.addMaxB).toBe(1);
    expect(normalized.mulMinA).toBe(3);
    expect(normalized.mulMaxA).toBe(12);
    expect(normalized.mulMinB).toBe(1);
    expect(normalized.mulMaxB).toBe(50);
  });

  it('builds operation-aware non-cheesable 80-in-8 distractors', () => {
    const rng = createSeededRng(2027);
    let cooldown = makeCooldownBuffer();
    for (let i = 0; i < 200; i += 1) {
      const q = generate80In8Question(rng, cooldown, true);
      expect(q.choices).toHaveLength(4);
      const parsed = q.choices!.map((c) => parseUserAnswer(c, q.integerOnly)!);
      if (q.integerOnly && q.op === 'mul') {
        const ansInt = toSafeInt(q.answer)!;
        const ansUnits = Math.abs(ansInt) % 10;
        const ansParity = Math.abs(ansInt) % 2;
        for (const p of parsed) {
          const val = toSafeInt(p)!;
          expect(Math.abs(val) % 2, `parity mismatch on ${q.display}: ${q.choices!.join(', ')}`).toBe(ansParity);
          expect(Math.abs(val) % 10, `units mismatch on ${q.display}: ${q.choices!.join(', ')}`).toBe(ansUnits);
        }
      }
      if (!q.integerOnly && q.kind === 'decimal_op' && q.answer.d === 2n) {
        // Every .5 answer distractor keeps .5 precision
        for (const p of parsed) {
          expect(p.d, `decimal precision mismatch on ${q.display}: ${q.choices!.join(', ')}`).toBe(2n);
        }
      }
      cooldown = pushCooldown(cooldown, q.canonicalKey);
    }
  });
});
