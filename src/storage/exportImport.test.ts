import { describe, expect, it } from 'vitest';
import { fromInt, mul, serializeRational } from '../engine/rational';
import { DEFAULT_CLASSIC_BOUNDS, type AttemptRecord, type SessionRecord } from '../engine/types';
import { buildAnkiTsv, buildSessionMarkdown } from './exportImport';

function makeMulAttempt(
  id: string,
  a: number,
  b: number,
  totalMs: number,
  overrides: Partial<AttemptRecord> = {},
): AttemptRecord {
  const prod = mul(fromInt(a), fromInt(b));
  return {
    id,
    sessionId: 's1',
    index: 0,
    timestamp: 1000,
    mode: 'classic',
    op: 'mul',
    kind: 'standard',
    display: `${a} \u00d7 ${b}`,
    canonicalKey: `mul|standard|${a}/1|${b}/1|${prod.n.toString()}/1`,
    left: serializeRational(fromInt(a)),
    right: serializeRational(fromInt(b)),
    eqResult: serializeRational(prod),
    answer: serializeRational(prod),
    integerOnly: true,
    acceptedForms: [prod.n.toString()],
    patternTags: ['mul:x8'],
    primaryTag: 'mul:x8',
    elapsedInSessionMs: 0,
    totalMs,
    thinkMs: Math.round(totalMs * 0.7),
    typeMs: totalMs - Math.round(totalMs * 0.7),
    wrongAttempts: [],
    correct: true,
    timedOut: false,
    stalled: false,
    hintUsed: false,
    backspaceCount: 0,
    ...overrides,
  };
}

describe('Anki TSV export', () => {
  it('outputs valid Anki headers, hides pattern label from front, filters out fast clean solves, and applies starred methods', () => {
    const fast = makeMulAttempt('a1', 3, 4, 800, { primaryTag: 'mul:x3', patternTags: ['mul:x3'] });
    const dupClean = makeMulAttempt('a2', 8, 87, 1800);
    const dupMiss = makeMulAttempt('a3', 8, 87, 4900, {
      correct: false,
      timedOut: true,
      stalled: true,
    });
    const stalled = makeMulAttempt('a4', 7, 68, 3200, {
      primaryTag: 'mul:x7',
      patternTags: ['mul:x7'],
      stalled: true,
    });

    const { tsv, cardCount } = buildAnkiTsv(
      [fast, dupClean, dupMiss, stalled],
      { 'mul:x8': 'distributive-split' },
      10,
    );

    // Fast clean 3 × 4 is filtered out; only miss + stall are exported
    expect(cardCount).toBe(2);
    const lines = tsv.trimEnd().split('\n');
    expect(lines[0]).toBe('#separator:tab');
    expect(lines[1]).toBe('#html:true');
    expect(lines[2]).toBe('#tags column:3');

    const rows = lines.slice(3);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.split('\t')).toHaveLength(3);
    }

    // Missed 8 × 87 must rank first, hide pattern label on front, show it on back, and use starred method
    const [front0, back0, tags0] = rows[0]!.split('\t') as [string, string, string];
    expect(front0).toContain('8 \u00d7 87');
    expect(front0).not.toContain('Multiplication \u00d78');
    expect(back0).toContain('696');
    expect(back0).toContain('Multiplication \u00d78');
    expect(back0).toContain('Left-to-right split');
    expect(tags0).toBe('zetalens classic mul_x8');

    // Stalled 7 × 68 is included; fast clean 3 × 4 is excluded
    expect(rows[1]).toContain('7 \u00d7 68');
    expect(tsv).not.toContain('3 \u00d7 4');
  });

  it('includes above-par solves and returns 0 cards when every attempt is clean and fast', () => {
    const cleanFast = [1000, 1000, 1000, 1000, 1000].map((ms, i) =>
      makeMulAttempt(`cf-${i}`, 3, 2 + i, ms, { primaryTag: 'mul:x3', patternTags: ['mul:x3'] }),
    );
    const allClean = buildAnkiTsv(cleanFast, {});
    expect(allClean.cardCount).toBe(0);
    expect(allClean.tsv).toBe('#separator:tab\n#html:true\n#tags column:3\n');

    const withSlow = [
      ...cleanFast,
      makeMulAttempt('slow-1', 3, 9, 1600, { primaryTag: 'mul:x3', patternTags: ['mul:x3'] }),
    ];
    const res = buildAnkiTsv(withSlow, {});
    expect(res.cardCount).toBe(1);
    expect(res.tsv).toContain('3 \u00d7 9');
  });

  it('handles empty attempts cleanly', () => {
    const res = buildAnkiTsv([], {});
    expect(res.cardCount).toBe(0);
    expect(res.tsv).toBe('#separator:tab\n#html:true\n#tags column:3\n');
  });

  it('exports backspaced/slow-start near-misses to Anki and labels them in Markdown', () => {
    const baseline = [1000, 1000, 1000, 1000, 1000].map((ms, i) =>
      makeMulAttempt(`b-${i}`, 3, 2 + i, ms, {
        primaryTag: 'mul:x3',
        patternTags: ['mul:x3'],
        thinkMs: 700,
        typeMs: 300,
      }),
    );
    const backspaced = makeMulAttempt('bs-1', 3, 8, 1000, {
      primaryTag: 'mul:x3',
      patternTags: ['mul:x3'],
      thinkMs: 700,
      typeMs: 300,
      backspaceCount: 1,
    });
    const slowStart = makeMulAttempt('ss-1', 3, 9, 1700, {
      primaryTag: 'mul:x3',
      patternTags: ['mul:x3'],
      thinkMs: 1500,
      typeMs: 200,
    });

    const anki = buildAnkiTsv([...baseline, backspaced, slowStart], {});
    expect(anki.cardCount).toBe(2);
    expect(anki.tsv).toContain('3 \u00d7 8');
    expect(anki.tsv).toContain('3 \u00d7 9');

    const session: SessionRecord = {
      id: 's1',
      startedAt: 1700000000000,
      endedAt: 1700000120000,
      config: {
        mode: 'classic',
        durationMs: 120_000,
        questionLimit: null,
        drillStyle: 'timed',
        targetPattern: null,
        banditPolicy: 'ucb1',
        choiceMode: false,
        classicBounds: DEFAULT_CLASSIC_BOUNDS,
      },
      totalQuestions: 7,
      correctCount: 7,
      wrongCount: 0,
      timeoutCount: 0,
      netScore: 7,
      medianTotalMs: 1000,
      meanTotalMs: 1100,
      medianThinkMs: 700,
      medianTypeMs: 300,
      stallCount: 0,
      accuracy: 1,
      fatigueSplits: [],
    };
    const md = buildSessionMarkdown(session, [...baseline, backspaced, slowStart]);
    expect(md).toContain('**Near-misses (hesitated, still right):** 2');
    expect(md).toContain('Near-miss (Backspaced)');
    expect(md).toContain('Near-miss (Slow start)');
  });
});
