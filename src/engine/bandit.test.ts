import { describe, expect, it } from 'vitest';
import {
  buildMultiplicationHeatmap,
  computeFatigueSplits,
  computePatternParMs,
  computeRobustStats,
  fitShiftedLogNormal,
} from './analytics';
import { BANDIT_WINDOW_SIZE, buildPatternSummaries, computeBanditArms, selectBanditArm } from './bandit';
import { serializeRational, fromInt } from './rational';
import { createSeededRng } from './rng';
import type { AttemptRecord, PatternTag } from './types';

function makeAttempt(
  idx: number,
  tag: PatternTag,
  totalMs: number,
  timestamp: number,
  wrong = false,
): AttemptRecord {
  return {
    id: `a-${tag}-${idx}-${timestamp}`,
    sessionId: 's1',
    index: idx,
    timestamp,
    mode: 'classic',
    op: tag.startsWith('div:') ? 'div' : tag.startsWith('add:') ? 'add' : tag.startsWith('sub:') ? 'sub' : 'mul',
    kind: 'standard',
    display: '8 × 9',
    canonicalKey: `mul|standard|8/1|9/1|72/1`,
    left: serializeRational(fromInt(8)),
    right: serializeRational(fromInt(9)),
    eqResult: serializeRational(fromInt(72)),
    answer: serializeRational(fromInt(72)),
    integerOnly: true,
    acceptedForms: ['72'],
    patternTags: [tag],
    primaryTag: tag,
    elapsedInSessionMs: idx * 1000,
    totalMs,
    thinkMs: Math.round(totalMs * 0.75),
    typeMs: totalMs - Math.round(totalMs * 0.75),
    wrongAttempts: wrong ? ['74'] : [],
    correct: true,
    timedOut: false,
    stalled: totalMs > 4000,
    hintUsed: false,
    backspaceCount: wrong ? 2 : 0,
  };
}

describe('analytics and non-stationary bandit', () => {
  it('computes robust latency stats and shifted log-normal fit', () => {
    const vals = [1100, 1200, 1250, 1300, 1400, 1600, 1900, 2400, 4800];
    const stats = computeRobustStats(vals);
    expect(stats.count).toBe(9);
    expect(stats.median).toBe(1400);
    expect(stats.iqr).toBeGreaterThan(0);
    expect(stats.trimmedMean).toBeLessThan(stats.mean);

    const fit = fitShiftedLogNormal(vals);
    expect(fit).not.toBeNull();
    expect(fit!.predictedP90Ms).toBeGreaterThan(stats.median);
  });

  it('decays mastered patterns naturally via the 30-attempt sliding window', () => {
    const attempts: AttemptRecord[] = [];
    // Establish empirical personal baseline with 5 clean solves (~1400ms)
    for (let i = 0; i < 5; i += 1) {
      attempts.push(makeAttempt(i, 'mul:x3', 1400, 500 + i, false));
    }
    // Old 30 slow/error-prone mul:x8 attempts
    for (let i = 0; i < 30; i += 1) {
      attempts.push(makeAttempt(i, 'mul:x8', 4600, 1000 + i, true));
    }
    const before = computeBanditArms(attempts, ['mul:x8', 'mul:x3'], 2).find((a) => a.tag === 'mul:x8')!;
    expect(before.windowAttempts).toHaveLength(BANDIT_WINDOW_SIZE);
    expect(before.parMs).toBe(1400);
    expect(before.meanReward).toBeGreaterThan(3);

    // Now add 30 fresh fast clean mul:x8 solves that push out the old ones
    for (let i = 0; i < 30; i += 1) {
      attempts.push(makeAttempt(30 + i, 'mul:x8', 1100, 50_000 + i, false));
    }
    const after = computeBanditArms(attempts, ['mul:x8', 'mul:x3'], 4).find((a) => a.tag === 'mul:x8')!;
    expect(after.windowAttempts).toHaveLength(BANDIT_WINDOW_SIZE);
    expect(after.medianMs).toBe(1100);
    expect(after.mistakeRate).toBe(0);
    expect(after.meanReward).toBeLessThan(before.meanReward * 0.25);
  });

  it('converges toward the slower/error-prone arm under both UCB1 and Thompson sampling', () => {
    const attempts: AttemptRecord[] = [];
    for (let i = 0; i < 20; i += 1) {
      attempts.push(makeAttempt(i, 'mul:x2', 900, 1000 + i, false));
      attempts.push(makeAttempt(i, 'mul:x8', 4400, 1000 + i, true));
    }
    const rng = createSeededRng(77);
    let picksX8 = 0;
    for (let i = 0; i < 50; i += 1) {
      if (selectBanditArm(attempts, 'thompson', rng, ['mul:x2', 'mul:x8'], 2) === 'mul:x8') {
        picksX8 += 1;
      }
    }
    expect(picksX8).toBeGreaterThan(40);
    expect(selectBanditArm(attempts, 'ucb1', rng, ['mul:x2', 'mul:x8'], 2)).toBe('mul:x8');
  });

  it('normalizes secondsLostPer120s by actual duration and avoids sliver buckets', () => {
    const attempts: AttemptRecord[] = [];
    for (let i = 0; i < 24; i += 1) {
      attempts.push(makeAttempt(i, 'mul:x8', 3550, 1000 + i, false));
    }
    const as120s = computeBanditArms(attempts, ['mul:x8'], 1, 120_000)[0]!;
    const as480s = computeBanditArms(attempts, ['mul:x8'], 1, 480_000)[0]!;
    expect(as480s.expectedFreqPer120s).toBeLessThan(as120s.expectedFreqPer120s);

    // 120.4s timer overshoot must stay 4 buckets, not spawn a tiny 0.4s 5th bucket
    const splits = computeFatigueSplits(attempts, 120_400, 30);
    expect(splits).toHaveLength(4);
  });

  it('reports null medianMs on heatmap cells containing only misses/timeouts', () => {
    const miss: AttemptRecord = {
      ...makeAttempt(0, 'mul:x8', 4000, 1000, false),
      correct: false,
      timedOut: true,
    };
    const hm = buildMultiplicationHeatmap([miss]);
    const cell = hm.cells.find((c) => c.rowLabel === '\u00d78' && c.colLabel === '2–9')!;
    expect(cell.count).toBe(1);
    expect(cell.solvedCount).toBe(0);
    expect(cell.medianMs).toBeNull();
    expect(cell.parMs).toBeNull();
    expect(cell.ratio).toBeNull();
  });

  it('uses hierarchical personal empirical par and returns null while calibrating (< 5 clean solves)', () => {
    const few = [makeAttempt(0, 'mul:x8', 2200, 1000, false), makeAttempt(1, 'mul:x8', 2400, 2000, false)];
    expect(computePatternParMs(few, 'mul:x8')).toBeNull();

    // 5 clean solves establish personal P25 without any hardcoded ms baseline
    const five = [1000, 1200, 1400, 1600, 1800].map((ms, i) =>
      makeAttempt(i, 'mul:x8', ms, 1000 + i * 100, false),
    );
    expect(computePatternParMs(five, 'mul:x8')).toBe(1200);
    // Sibling mul pattern falls back hierarchically to personal op P25
    expect(computePatternParMs(five, 'mul:x7')).toBe(1200);
    // Unseen Classic op falls back hierarchically to Classic tier personal P25
    expect(computePatternParMs(five, 'add:no_carry')).toBe(1200);
    // Quant patterns MUST NOT inherit Classic mul par
    expect(computePatternParMs(five, 'quant:missing_op')).toBeNull();
    expect(computePatternParMs(five, 'mul:2x2_general')).toBeNull();

    // Heatmap computes relative ratio against personal par
    const slow = [
      ...five,
      makeAttempt(5, 'mul:x8', 2400, 2000, false),
    ];
    const hm = buildMultiplicationHeatmap(slow);
    const cell = hm.cells.find((c) => c.rowLabel === '\u00d78' && c.colLabel === '2–9')!;
    // P25 of [1000, 1200, 1400, 1600, 1800, 2400] = 1250ms
    expect(cell.parMs).toBe(1250);
    expect(cell.ratio).not.toBeNull();
    expect(cell.ratio!).toBeGreaterThan(1);
  });

  it('applies cross-day retention decay so stale patterns resurface over equally-fast fresh ones', () => {
    const DAY = 86_400_000;
    const now = 30 * DAY;
    const attempts: AttemptRecord[] = [];
    // Both mul:x6 (fresh) and mul:x7 (10 days stale) have identical speed and accuracy
    for (let i = 0; i < 10; i += 1) {
      attempts.push(makeAttempt(i, 'mul:x6', 1500, now - i * 1000, false));
      attempts.push(makeAttempt(i, 'mul:x7', 1500, now - 10 * DAY - i * 1000, false));
    }

    const arms = computeBanditArms(attempts, ['mul:x6', 'mul:x7'], 2, undefined, now);
    const fresh = arms.find((a) => a.tag === 'mul:x6')!;
    const stale = arms.find((a) => a.tag === 'mul:x7')!;

    expect(fresh.retrievability).toBe(1);
    expect(fresh.retentionBoost).toBe(0);
    expect(fresh.retentionDue).toBe(false);

    expect(stale.daysSinceLast).toBeCloseTo(10, 1);
    expect(stale.retrievability!).toBeLessThan(0.75);
    expect(stale.retentionDue).toBe(true);
    expect(stale.retentionBoost).toBeGreaterThan(0);
    expect(stale.ucbScore).toBeGreaterThan(fresh.ucbScore);

    const rng = createSeededRng(12);
    expect(selectBanditArm(attempts, 'ucb1', rng, ['mul:x6', 'mul:x7'], 2, undefined, now)).toBe('mul:x7');

    // Clean, heavily practiced arm retains a longer half-life than an error-prone arm at the same age
    const cmpAttempts: AttemptRecord[] = [];
    for (let i = 0; i < 30; i += 1) {
      cmpAttempts.push(makeAttempt(i, 'mul:x4', 1200, now - 5 * DAY - i * 1000, false));
      cmpAttempts.push(makeAttempt(i, 'mul:x9', 3500, now - 5 * DAY - i * 1000, true));
    }
    const cmpArms = computeBanditArms(cmpAttempts, ['mul:x4', 'mul:x9'], 4, undefined, now);
    const clean = cmpArms.find((a) => a.tag === 'mul:x4')!;
    const rough = cmpArms.find((a) => a.tag === 'mul:x9')!;
    expect(clean.retrievability!).toBeGreaterThan(rough.retrievability!);

    // buildPatternSummaries ranks retentionDue arms ahead of equally-fast (0.0s lost) fresh arms
    const summaries = buildPatternSummaries(attempts, 'ucb1', 2, ['mul:x6', 'mul:x7'], undefined, now);
    expect(summaries[0]!.tag).toBe('mul:x7');
    expect(summaries[0]!.retentionDue).toBe(true);
  });
});
