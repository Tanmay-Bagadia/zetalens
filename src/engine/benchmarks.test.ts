import { describe, expect, it } from 'vitest';
import { getSessionElapsedMs } from './analytics';
import {
  COMPANY_BENCHMARKS,
  buildSessionDiagnosis,
  computeReadinessOverview,
  evaluateCompanyStatus,
  evaluateSessionBenchmark,
  formatDeltaSpeed,
  formatHesitationDetail,
  formatSpeed,
} from './benchmarks';
import { fromInt, serializeRational } from './rational';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type PatternSummary,
  type SessionRecord,
} from './types';

function makeSession(overrides: Partial<SessionRecord> & { mode?: SessionRecord['config']['mode']; durationMs?: number | null }): SessionRecord {
  const mode = overrides.mode ?? overrides.config?.mode ?? 'classic';
  const durationMs = overrides.durationMs !== undefined ? overrides.durationMs : 120_000;
  return {
    id: overrides.id ?? 's-test',
    startedAt: overrides.startedAt ?? 1000,
    endedAt: overrides.endedAt ?? 121_000,
    config: overrides.config ?? {
      mode,
      durationMs,
      questionLimit: mode === 'quant_80_in_8' ? 80 : null,
      drillStyle: 'timed',
      targetPattern: null,
      banditPolicy: 'ucb1',
      choiceMode: false,
      classicBounds: DEFAULT_CLASSIC_BOUNDS,
    },
    totalQuestions: overrides.totalQuestions ?? 50,
    correctCount: overrides.correctCount ?? 50,
    wrongCount: overrides.wrongCount ?? 0,
    timeoutCount: overrides.timeoutCount ?? 0,
    netScore: overrides.netScore ?? overrides.correctCount ?? 50,
    medianTotalMs: overrides.medianTotalMs ?? 1900,
    meanTotalMs: overrides.meanTotalMs ?? 2000,
    medianThinkMs: overrides.medianThinkMs ?? 1600,
    medianTypeMs: overrides.medianTypeMs ?? 300,
    stallCount: overrides.stallCount ?? 1,
    accuracy: overrides.accuracy ?? 1,
    fatigueSplits: overrides.fatigueSplits ?? [],
  };
}

describe('benchmarks and plain-English diagnostics', () => {
  it('formats speeds and signed deltas in seconds cleanly', () => {
    expect(formatSpeed(0)).toBe('\u2014');
    expect(formatSpeed(850)).toBe('0.85s');
    expect(formatSpeed(1850)).toBe('1.85s');
    expect(formatSpeed(12340)).toBe('12.3s');
    expect(formatDeltaSpeed(0)).toBe('0.00s');
    expect(formatDeltaSpeed(420)).toBe('+0.42s');
    expect(formatDeltaSpeed(-180)).toBe('\u22120.18s');
  });

  it('evaluates Classic, 80-in-8, and Quant Sprint benchmark tiers accurately', () => {
    const classic120 = evaluateSessionBenchmark(makeSession({ mode: 'classic', durationMs: 120_000, correctCount: 60 }));
    expect(classic120).not.toBeNull();
    expect(classic120!.isExtrapolated).toBe(false);
    expect(classic120!.isCustomBounds).toBe(false);
    expect(classic120!.isOfficial).toBe(true);
    expect(classic120!.tier.id).toBe('ready');
    expect(classic120!.nextTier?.id).toBe('strong');
    expect(classic120!.pointsToNext).toBe(15);

    // 60s run extrapolated to 120s is NOT official
    const classic60 = evaluateSessionBenchmark(makeSession({ mode: 'classic', durationMs: 60_000, correctCount: 36 }));
    expect(classic60!.isExtrapolated).toBe(true);
    expect(classic60!.isOfficial).toBe(false);
    expect(classic60!.score).toBe(72);
    expect(classic60!.tier.id).toBe('ready');

    // Custom bounds flag is NOT official
    const customBoundsSession = makeSession({
      mode: 'classic',
      correctCount: 95,
      config: {
        mode: 'classic',
        durationMs: 120_000,
        questionLimit: null,
        drillStyle: 'timed',
        targetPattern: null,
        banditPolicy: 'ucb1',
        choiceMode: false,
        classicBounds: { ...DEFAULT_CLASSIC_BOUNDS, ops: ['add'] },
      },
    });
    const customEval = evaluateSessionBenchmark(customBoundsSession)!;
    expect(customEval.isCustomBounds).toBe(true);
    expect(customEval.isOfficial).toBe(false);
    expect(customEval.tier.id).toBe('elite');

    // 80-in-8 negative score and passing cutoff (55+)
    const eightyNeg = evaluateSessionBenchmark(makeSession({ mode: 'quant_80_in_8', durationMs: 480_000, netScore: -4, correctCount: 2, wrongCount: 6 }));
    expect(eightyNeg!.tier.id).toBe('building');
    const eightyPass = evaluateSessionBenchmark(makeSession({ mode: 'quant_80_in_8', durationMs: 480_000, netScore: 55, correctCount: 57, wrongCount: 2 }));
    expect(eightyPass!.tier.id).toBe('ready');
    expect(eightyPass!.isOfficial).toBe(true);
    expect(eightyPass!.nextTier?.minScore).toBe(65);

    // Quant Sprint
    const sprint = evaluateSessionBenchmark(makeSession({ mode: 'quant_sprint', durationMs: 120_000, correctCount: 39 }));
    expect(sprint!.tier.id).toBe('strong');
    expect(sprint!.isOfficial).toBe(true);
  });

  it('excludes 30s extrapolated and custom-bounds sessions from readiness & firm badges', () => {
    const shortClassic = makeSession({ id: 'c30', mode: 'classic', durationMs: 30_000, correctCount: 22 }); // 88 proj
    const shortSprint = makeSession({ id: 'q30', mode: 'quant_sprint', durationMs: 30_000, correctCount: 15 }); // 60 proj
    const customClassic = makeSession({
      id: 'ccustom',
      mode: 'classic',
      correctCount: 99,
      config: {
        mode: 'classic',
        durationMs: 120_000,
        questionLimit: null,
        drillStyle: 'timed',
        targetPattern: null,
        banditPolicy: 'ucb1',
        choiceMode: false,
        classicBounds: { ...DEFAULT_CLASSIC_BOUNDS, addMaxA: 5, addMaxB: 5 },
      },
    });
    const overview = computeReadinessOverview([shortClassic, shortSprint, customClassic], [], []);
    expect(overview.bestByCategory.classic).toBeUndefined();
    expect(overview.bestByCategory.quant_sprint).toBeUndefined();
    const classicCard = overview.categories.find((c) => c.category === 'classic')!;
    expect(classicCard.sessionCount).toBe(0);
    expect(classicCard.unqualifiedCount).toBe(2);
    const citadel = COMPANY_BENCHMARKS.find((c) => c.id === 'citadel')!;
    expect(evaluateCompanyStatus(citadel, overview.bestByCategory)).toBe('untested');
  });

  it('does not blame typing on a 0-score session and computes actual elapsed time', () => {
    const zeroSession = makeSession({
      mode: 'classic',
      durationMs: 30_000,
      correctCount: 0,
      timeoutCount: 1,
      medianTotalMs: 0,
      medianThinkMs: 0,
      medianTypeMs: 0,
    });
    const dummyAttempt: AttemptRecord = {
      id: 'z1',
      sessionId: 's-test',
      index: 0,
      timestamp: 1000,
      mode: 'classic',
      op: 'add',
      kind: 'standard',
      display: '12 + 13',
      canonicalKey: 'add|standard|12/1|13/1|25/1',
      left: serializeRational(fromInt(12)),
      right: serializeRational(fromInt(13)),
      eqResult: serializeRational(fromInt(25)),
      answer: serializeRational(fromInt(25)),
      integerOnly: true,
      acceptedForms: ['25'],
      patternTags: ['add:no_carry'],
      primaryTag: 'add:no_carry',
      elapsedInSessionMs: 0,
      totalMs: 30_000,
      thinkMs: 30_000,
      typeMs: 0,
      wrongAttempts: [],
      correct: false,
      timedOut: true,
      stalled: false,
      hintUsed: false,
      backspaceCount: 0,
    };
    const diag = buildSessionDiagnosis(zeroSession, [dummyAttempt]);
    expect(diag.summary.toLowerCase()).not.toContain('typing');
    expect(diag.summary.toLowerCase()).toContain('no solved');

    const early80 = makeSession({
      mode: 'quant_80_in_8',
      durationMs: 480_000,
      startedAt: 10_000,
      endedAt: 65_000,
      correctCount: 25,
      wrongCount: 55,
      netScore: -30,
    });
    expect(getSessionElapsedMs(early80)).toBe(55_000);
  });

  it('evaluates company status across untested, building, close, and meets', () => {
    const optiver = COMPANY_BENCHMARKS.find((c) => c.id === 'optiver')!;
    expect(evaluateCompanyStatus(optiver, {})).toBe('untested');
    expect(evaluateCompanyStatus(optiver, { classic: 45 })).toBe('building');
    expect(evaluateCompanyStatus(optiver, { classic: 62 })).toBe('close'); // 62/70 = 0.885
    expect(evaluateCompanyStatus(optiver, { classic: 72, quant_80_in_8: 58, quant_sprint: 34 })).toBe('meets');
    // Weakest check governs (e.g., strong Classic but low 80-in-8)
    expect(evaluateCompanyStatus(optiver, { classic: 75, quant_80_in_8: 40 })).toBe('building');
  });

  it('generates plain-English session diagnosis identifying weakest pattern and late-run fade', () => {
    const session = makeSession({
      mode: 'classic',
      medianThinkMs: 1800,
      medianTypeMs: 300,
      fatigueSplits: [
        { startSec: 0, endSec: 30, count: 14, correctCount: 14, solvesPerMin: 28, medianTotalMs: 1800, medianThinkMs: 1500, errorRate: 0, stallCount: 0 },
        { startSec: 30, endSec: 60, count: 9, correctCount: 9, solvesPerMin: 18, medianTotalMs: 2600, medianThinkMs: 2200, errorRate: 0, stallCount: 2 },
      ],
    });
    const attempts: AttemptRecord[] = [
      {
        id: 'a1',
        sessionId: 's1',
        index: 0,
        timestamp: 1000,
        mode: 'classic',
        op: 'mul',
        kind: 'standard',
        display: '8 × 67',
        canonicalKey: 'mul|standard|8/1|67/1|536/1',
        left: serializeRational(fromInt(8)),
        right: serializeRational(fromInt(67)),
        eqResult: serializeRational(fromInt(536)),
        answer: serializeRational(fromInt(536)),
        integerOnly: true,
        acceptedForms: ['536'],
        patternTags: ['mul:x8'],
        primaryTag: 'mul:x8',
        elapsedInSessionMs: 0,
        totalMs: 4200,
        thinkMs: 3800,
        typeMs: 400,
        wrongAttempts: [],
        correct: true,
        timedOut: false,
        stalled: true,
        hintUsed: false,
        backspaceCount: 0,
      },
    ];
    const diag = buildSessionDiagnosis(session, attempts);
    expect(diag.weakestTag).toBe('mul:x8');
    expect(diag.summary).toContain('Multiplication ×8');
    expect(diag.summary).toContain('faded');
  });

  it('formats hesitation details, adds near-miss diagnosis callouts, and surfaces readiness takeaways', () => {
    const baseAttempt: AttemptRecord = {
      id: 'h1',
      sessionId: 's1',
      index: 0,
      timestamp: 1000,
      mode: 'classic',
      op: 'mul',
      kind: 'standard',
      display: '7 × 68',
      canonicalKey: 'mul|standard|7/1|68/1|476/1',
      left: serializeRational(fromInt(7)),
      right: serializeRational(fromInt(68)),
      eqResult: serializeRational(fromInt(476)),
      answer: serializeRational(fromInt(476)),
      integerOnly: true,
      acceptedForms: ['476'],
      patternTags: ['mul:x7'],
      primaryTag: 'mul:x7',
      elapsedInSessionMs: 0,
      totalMs: 3200,
      thinkMs: 2400,
      typeMs: 800,
      wrongAttempts: ['466'],
      correct: true,
      timedOut: false,
      stalled: false,
      hintUsed: false,
      backspaceCount: 2,
    };

    expect(
      formatHesitationDetail(
        {
          isHesitation: true,
          reasons: ['wrong_try', 'slow_start'],
          primaryReason: 'wrong_try',
          label: 'Retried',
          thinkBaselineMs: 1000,
        },
        baseAttempt,
      ),
    ).toBe('Retried (466) before solving · 2.40s think vs 1.00s typical');

    expect(
      formatHesitationDetail(
        {
          isHesitation: true,
          reasons: ['backspaced'],
          primaryReason: 'backspaced',
          label: 'Backspaced',
          thinkBaselineMs: 1000,
        },
        { ...baseAttempt, wrongAttempts: [], backspaceCount: 1 },
      ),
    ).toBe('Backspaced 1× before solving');

    const session = makeSession({ mode: 'classic', medianTotalMs: 1500, correctCount: 2 });
    const diag = buildSessionDiagnosis(session, [
      baseAttempt,
      { ...baseAttempt, id: 'h2', index: 1, wrongAttempts: [], totalMs: 2900, thinkMs: 2500, backspaceCount: 1 },
    ]);
    expect(diag.nearMissCount).toBe(2);
    expect(diag.summary).toContain('2 near-misses');

    const weakPattern: PatternSummary = {
      tag: 'mul:x7',
      label: 'Multiplication ×7',
      op: 'mul',
      count: 10,
      windowCount: 10,
      medianMs: 1600,
      parMs: 1500,
      mistakeRate: 0.05,
      stallRate: 0,
      hesitationRate: 0.4,
      expectedFreqPer120s: 2,
      secondsLostPer120s: 0.2,
      banditScore: 1,
      banditShare: 10,
      lastPracticedAt: 1000,
      daysSinceLast: 0,
      retrievability: 1,
      retentionDue: false,
    };
    const overview = computeReadinessOverview([session], [], [weakPattern]);
    expect(overview.takeaways.some((t) => t.includes('near-misses 40%'))).toBe(true);
  });

  it('labels low-sample leaks as early signals and prefers patterns with >= 5 attempts', () => {
    const session = makeSession({ mode: 'classic', medianTotalMs: 1500, correctCount: 10 });
    const earlyUnsolved: PatternSummary = {
      tag: 'mul:x6',
      label: 'Multiplication ×6',
      op: 'mul',
      count: 1,
      windowCount: 1,
      medianMs: 0,
      parMs: null,
      mistakeRate: 1,
      stallRate: 0,
      hesitationRate: 0,
      expectedFreqPer120s: 1,
      secondsLostPer120s: 15,
      banditScore: 5,
      banditShare: 50,
      lastPracticedAt: 1000,
      daysSinceLast: 0,
      retrievability: 1,
      retentionDue: false,
    };

    const earlyOnly = computeReadinessOverview([session], [], [earlyUnsolved]);
    expect(earlyOnly.takeaways[0]).toContain('Early signal (1 attempt): Multiplication ×6');
    expect(earlyOnly.takeaways[0]).toContain('unsolved / timed out');

    const established: PatternSummary = {
      ...earlyUnsolved,
      tag: 'div:by3',
      label: 'Division ÷3',
      op: 'div',
      count: 6,
      windowCount: 6,
      medianMs: 3200,
      parMs: 1800,
      secondsLostPer120s: 4.2,
    };
    const both = computeReadinessOverview([session], [], [earlyUnsolved, established]);
    expect(both.takeaways[0]).toContain('Your biggest leak is Division ÷3');
    expect(both.takeaways[0]).toContain('6 attempts');
  });
});
