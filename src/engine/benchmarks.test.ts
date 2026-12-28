import { describe, expect, it } from 'vitest';
import {
  COMPANY_BENCHMARKS,
  buildSessionDiagnosis,
  evaluateCompanyStatus,
  evaluateSessionBenchmark,
  formatDeltaSpeed,
  formatSpeed,
} from './benchmarks';
import { fromInt, serializeRational } from './rational';
import { DEFAULT_CLASSIC_BOUNDS, type AttemptRecord, type SessionRecord } from './types';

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
    expect(classic120!.tier.id).toBe('ready');
    expect(classic120!.nextTier?.id).toBe('strong');
    expect(classic120!.pointsToNext).toBe(10);

    // 60s run extrapolated to 120s
    const classic60 = evaluateSessionBenchmark(makeSession({ mode: 'classic', durationMs: 60_000, correctCount: 36 }));
    expect(classic60!.isExtrapolated).toBe(true);
    expect(classic60!.score).toBe(72);
    expect(classic60!.tier.id).toBe('strong');

    // Custom bounds flag
    const customBoundsSession = makeSession({
      mode: 'classic',
      correctCount: 80,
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
    expect(evaluateSessionBenchmark(customBoundsSession)!.isCustomBounds).toBe(true);

    // 80-in-8 negative score and passing cutoff (55+)
    const eightyNeg = evaluateSessionBenchmark(makeSession({ mode: 'quant_80_in_8', durationMs: 480_000, netScore: -4, correctCount: 2, wrongCount: 6 }));
    expect(eightyNeg!.tier.id).toBe('building');
    const eightyPass = evaluateSessionBenchmark(makeSession({ mode: 'quant_80_in_8', durationMs: 480_000, netScore: 55, correctCount: 57, wrongCount: 2 }));
    expect(eightyPass!.tier.id).toBe('ready');
    expect(eightyPass!.nextTier?.minScore).toBe(65);

    // Quant Sprint
    const sprint = evaluateSessionBenchmark(makeSession({ mode: 'quant_sprint', durationMs: 120_000, correctCount: 39 }));
    expect(sprint!.tier.id).toBe('strong');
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
});
