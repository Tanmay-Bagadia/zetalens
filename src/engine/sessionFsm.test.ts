import { describe, expect, it } from 'vitest';
import { selectBanditArm } from './bandit';
import { formatCanonical, fromInt, serializeRational } from './rational';
import { createSeededRng } from './rng';
import {
  createSessionState,
  finalizeSession,
  transitionSession,
  type TransitionContext,
} from './sessionFsm';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type PatternTag,
  type Question,
  type SessionConfig,
} from './types';

function makeFixedQuestion(id: string, left: number, right: number): Question {
  const ans = fromInt(left * right);
  return {
    id,
    canonicalKey: `mul|standard|${left}/1|${right}/1|${left * right}/1`,
    mode: 'classic',
    op: 'mul',
    kind: 'standard',
    left: fromInt(left),
    right: fromInt(right),
    eqResult: ans,
    answer: ans,
    integerOnly: true,
    display: `${left} \u00d7 ${right}`,
    acceptedForms: [formatCanonical(ans)],
    patternTags: ['mul:x12'],
    primaryTag: 'mul:x12',
  };
}

const classicConfig: SessionConfig = {
  mode: 'classic',
  durationMs: 30_000,
  questionLimit: null,
  drillStyle: 'timed',
  targetPattern: null,
  banditPolicy: 'ucb1',
  choiceMode: false,
  classicBounds: DEFAULT_CLASSIC_BOUNDS,
};

function makeCtx(questions: Question[]): TransitionContext {
  return {
    nextQuestion: (_cd, idx) => questions[idx % questions.length] ?? null,
  };
}

describe('sessionFsm telemetry and safety guards', () => {
  it('never previews Q1 in IDLE and paints Q1 strictly on START', () => {
    const state = createSessionState('s1', classicConfig);
    expect(state.status).toBe('IDLE');
    expect(state.currentQuestion).toBeNull();

    const started = transitionSession(
      state,
      { type: 'START', nowMs: 1000, wallNowMs: 10_000 },
      makeCtx([makeFixedQuestion('q1', 12, 12)]),
    );
    expect(started.state.status).toBe('RUNNING');
    expect(started.state.currentQuestion?.id).toBe('q1');
    expect(started.state.shownAtMs).toBe(1000);
  });

  it('keeps firstKeystrokeMs strictly write-once even on full backspace and records diverged peaks once', () => {
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12), makeFixedQuestion('q2', 7, 8)]);
    let s = createSessionState('s2', classicConfig);
    s = transitionSession(s, { type: 'START', nowMs: 1000, wallNowMs: 1000 }, ctx).state;

    // Type wrong answer 148
    s = transitionSession(s, { type: 'KEYSTROKE', value: '1', inputKind: 'insert', nowMs: 1800, wallNowMs: 1800 }, ctx).state;
    expect(s.firstKeystrokeMs).toBe(1800);
    s = transitionSession(s, { type: 'KEYSTROKE', value: '14', inputKind: 'insert', nowMs: 1900, wallNowMs: 1900 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '148', inputKind: 'insert', nowMs: 2000, wallNowMs: 2000 }, ctx).state;

    // Full backspace chain 148 -> 14 -> 1 -> ""
    s = transitionSession(s, { type: 'KEYSTROKE', value: '14', inputKind: 'delete', nowMs: 2150, wallNowMs: 2150 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '1', inputKind: 'delete', nowMs: 2250, wallNowMs: 2250 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '', inputKind: 'clear', nowMs: 2350, wallNowMs: 2350 }, ctx).state;

    // firstKeystrokeMs MUST remain 1800!
    expect(s.firstKeystrokeMs).toBe(1800);
    expect(s.wrongAttempts).toEqual(['148']);

    // Second wrong attempt 149 -> 14 -> 144 (auto-advance)
    s = transitionSession(s, { type: 'KEYSTROKE', value: '149', inputKind: 'insert', nowMs: 2500, wallNowMs: 2500 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '14', inputKind: 'delete', nowMs: 2600, wallNowMs: 2600 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '144', inputKind: 'insert', nowMs: 2700, wallNowMs: 2700 }, ctx).state;

    expect(s.attempts).toHaveLength(1);
    const a = s.attempts[0]!;
    expect(a.correct).toBe(true);
    expect(a.totalMs).toBe(1700);
    expect(a.thinkMs).toBe(800);
    expect(a.typeMs).toBe(900);
    expect(a.thinkMs + a.typeMs).toBe(a.totalMs);
    expect(a.wrongAttempts).toEqual(['148', '149']);
    expect(s.currentQuestion?.id).toBe('q2');
    expect(s.firstKeystrokeMs).toBeNull();
  });

  it('ignores empty Enter in 80-in-8 and scores +1/-1 otherwise', () => {
    const cfg80: SessionConfig = {
      ...classicConfig,
      mode: 'quant_80_in_8',
      durationMs: 480_000,
      questionLimit: 80,
    };
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12), makeFixedQuestion('q2', 7, 8)]);
    let s = createSessionState('s80', cfg80);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;

    // Empty enter ignored
    s = transitionSession(s, { type: 'SUBMIT', raw: '   ', nowMs: 200, wallNowMs: 200 }, ctx).state;
    expect(s.attempts).toHaveLength(0);
    expect(s.currentQuestion?.id).toBe('q1');

    // Correct typed value does NOT auto-advance in 80-in-8
    s = transitionSession(s, { type: 'KEYSTROKE', value: '144', inputKind: 'insert', nowMs: 900, wallNowMs: 900 }, ctx).state;
    expect(s.attempts).toHaveLength(0);

    // Explicit Enter commits +1
    s = transitionSession(s, { type: 'SUBMIT', nowMs: 1000, wallNowMs: 1000 }, ctx).state;
    expect(s.attempts).toHaveLength(1);
    expect(s.attempts[0]!.correct).toBe(true);

    // Wrong commit logs -1
    s = transitionSession(s, { type: 'SUBMIT', raw: '54', nowMs: 2000, wallNowMs: 2000 }, ctx).state;
    expect(s.attempts).toHaveLength(2);
    expect(s.attempts[1]!.correct).toBe(false);
    expect(s.attempts[1]!.wrongAttempts).toEqual(['54']);

    const { session } = finalizeSession(s, {});
    expect(session.netScore).toBe(0);
  });

  it('captures unfinished active question on timeout and flags abort cleanly', () => {
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12)]);
    let s = createSessionState('st', classicConfig);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '1', inputKind: 'insert', nowMs: 29_000, wallNowMs: 29_000 }, ctx).state;
    const ended = transitionSession(s, { type: 'TICK', nowMs: 30_000, wallNowMs: 30_000 }, ctx);

    expect(ended.state.status).toBe('FINISHED');
    expect(ended.effects).toEqual([{ type: 'SESSION_FINISHED', aborted: false }]);
    expect(ended.state.attempts).toHaveLength(1);
    expect(ended.state.attempts[0]!.timedOut).toBe(true);
    expect(ended.state.attempts[0]!.thinkMs).toBe(29_000);
    expect(ended.state.attempts[0]!.typeMs).toBe(1000);

    let sAbort = createSessionState('sa', classicConfig);
    sAbort = transitionSession(sAbort, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    const aborted = transitionSession(sAbort, { type: 'ABORT', nowMs: 5000, wallNowMs: 5000 }, ctx);
    expect(aborted.state.aborted).toBe(true);
    expect(aborted.effects).toEqual([{ type: 'SESSION_FINISHED', aborted: true }]);
  });

  it('supports voluntary FINISH in Deliberate mode without phantom timeouts', () => {
    const delibCfg: SessionConfig = {
      ...classicConfig,
      mode: 'pattern_drill',
      durationMs: null,
      drillStyle: 'deliberate',
      targetPattern: 'mul:x12',
    };
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12), makeFixedQuestion('q2', 12, 8)]);

    // 0 attempts -> treated as aborted
    let empty = createSessionState('sd0', delibCfg);
    empty = transitionSession(empty, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    const emptyEnd = transitionSession(empty, { type: 'FINISH', nowMs: 4000, wallNowMs: 4000 }, ctx);
    expect(emptyEnd.state.aborted).toBe(true);
    expect(emptyEnd.effects).toEqual([{ type: 'SESSION_FINISHED', aborted: true }]);

    // >=1 attempt -> saved cleanly with no unanswered timeout row
    let s = createSessionState('sd1', delibCfg);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '144', inputKind: 'insert', nowMs: 1200, wallNowMs: 1200 }, ctx).state;
    const done = transitionSession(s, { type: 'FINISH', nowMs: 3000, wallNowMs: 3000 }, ctx);
    expect(done.state.status).toBe('FINISHED');
    expect(done.state.aborted).toBe(false);
    expect(done.state.attempts).toHaveLength(1);
    expect(done.state.attempts[0]!.timedOut).toBe(false);
  });

  it('caps early-finish 80-in-8 fatigue splits to actual elapsed time', () => {
    const cfg80: SessionConfig = {
      ...classicConfig,
      mode: 'quant_80_in_8',
      durationMs: 480_000,
      questionLimit: 2,
    };
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12), makeFixedQuestion('q2', 7, 8)]);
    let s = createSessionState('s80-fast', cfg80);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    s = transitionSession(s, { type: 'SUBMIT', raw: '144', nowMs: 1000, wallNowMs: 1000 }, ctx).state;
    s = transitionSession(s, { type: 'SUBMIT', raw: '56', nowMs: 2500, wallNowMs: 2500 }, ctx).state;
    const { session } = finalizeSession(s, {});
    expect(session.fatigueSplits).toHaveLength(1);
  });

  it('never flags stalls against a hardcoded 4500ms threshold when < 5 solves exist', () => {
    const ctx = makeCtx([makeFixedQuestion('q1', 12, 12)]);
    let s = createSessionState('s-nostall', classicConfig);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 0 }, ctx).state;
    s = transitionSession(s, { type: 'KEYSTROKE', value: '144', inputKind: 'insert', nowMs: 6000, wallNowMs: 6000 }, ctx).state;
    const { attempts } = finalizeSession(s, {}, null);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.stalled).toBe(false);

    // With an empirical personal median (e.g. 2000ms), 6000ms > 1.8 * 2000ms -> stalled
    const { attempts: withMed } = finalizeSession(s, { mul: 2000 }, 2000);
    expect(withMed[0]!.stalled).toBe(true);
  });

  it('passes live in-session attempts to nextQuestion so UCB1 rotates off a due arm', () => {
    const DAY = 86_400_000;
    const now = 30 * DAY;
    const arms: PatternTag[] = ['div:by5', 'mul:x8', 'add:carry_10'];
    const history: AttemptRecord[] = [];
    for (let i = 0; i < 6; i += 1) {
      history.push({
        id: `h-d5-${i}`,
        sessionId: 'hist',
        index: i,
        timestamp: now - 10 * DAY - i * 1000,
        mode: 'classic',
        op: 'div',
        kind: 'standard',
        display: '50 ÷ 5',
        canonicalKey: 'div|standard|50/1|5/1|10/1',
        left: serializeRational(fromInt(50)),
        right: serializeRational(fromInt(5)),
        eqResult: serializeRational(fromInt(10)),
        answer: serializeRational(fromInt(10)),
        integerOnly: true,
        acceptedForms: ['10'],
        patternTags: ['div:by5'],
        primaryTag: 'div:by5',
        elapsedInSessionMs: i * 1000,
        totalMs: 1200,
        thinkMs: 900,
        typeMs: 300,
        wrongAttempts: [],
        correct: true,
        timedOut: false,
        stalled: false,
        hintUsed: false,
        backspaceCount: 0,
      });
      history.push({
        id: `h-m8-${i}`,
        sessionId: 'hist',
        index: i,
        timestamp: now - i * 1000,
        mode: 'classic',
        op: 'mul',
        kind: 'standard',
        display: '8 × 7',
        canonicalKey: 'mul|standard|8/1|7/1|56/1',
        left: serializeRational(fromInt(8)),
        right: serializeRational(fromInt(7)),
        eqResult: serializeRational(fromInt(56)),
        answer: serializeRational(fromInt(56)),
        integerOnly: true,
        acceptedForms: ['56'],
        patternTags: ['mul:x8'],
        primaryTag: 'mul:x8',
        elapsedInSessionMs: i * 1000,
        totalMs: 1200,
        thinkMs: 900,
        typeMs: 300,
        wrongAttempts: [],
        correct: true,
        timedOut: false,
        stalled: false,
        hintUsed: false,
        backspaceCount: 0,
      });
      history.push({
        id: `h-a10-${i}`,
        sessionId: 'hist',
        index: i,
        timestamp: now - i * 1000,
        mode: 'classic',
        op: 'add',
        kind: 'standard',
        display: '18 + 7',
        canonicalKey: 'add|standard|18/1|7/1|25/1',
        left: serializeRational(fromInt(18)),
        right: serializeRational(fromInt(7)),
        eqResult: serializeRational(fromInt(25)),
        answer: serializeRational(fromInt(25)),
        integerOnly: true,
        acceptedForms: ['25'],
        patternTags: ['add:carry_10'],
        primaryTag: 'add:carry_10',
        elapsedInSessionMs: i * 1000,
        totalMs: 1200,
        thinkMs: 900,
        typeMs: 300,
        wrongAttempts: [],
        correct: true,
        timedOut: false,
        stalled: false,
        hintUsed: false,
        backspaceCount: 0,
      });
    }

    const rng = createSeededRng(123);
    const chosenArms: PatternTag[] = [];
    const observedCounts: number[] = [];
    const adaptiveCtx: TransitionContext = {
      nextQuestion: (_cd, idx, sessionAttempts = []) => {
        observedCounts.push(sessionAttempts.length);
        const arm = selectBanditArm([...history, ...sessionAttempts], 'ucb1', rng, arms, 3, undefined, now);
        chosenArms.push(arm);
        const q = makeFixedQuestion(`aq-${idx}`, 4, 5);
        return { ...q, primaryTag: arm, patternTags: [arm] };
      },
    };

    const adaptiveCfg: SessionConfig = { ...classicConfig, mode: 'adaptive_bandit', banditPolicy: 'ucb1' };
    let s = createSessionState('s-adapt', adaptiveCfg);
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: now }, adaptiveCtx).state;
    // Complete Q1 cleanly -> Q2 MUST see sessionAttempts.length === 1 and rotate off due div:by5
    s = transitionSession(s, { type: 'KEYSTROKE', value: '20', inputKind: 'insert', nowMs: 900, wallNowMs: now + 900 }, adaptiveCtx).state;
    expect(observedCounts).toEqual([0, 1]);
    expect(chosenArms[0]).toBe('div:by5');
    expect(chosenArms[1]).not.toBe('div:by5');
  });

  it('scopes stall detection by Classic vs Quant tier when historicalAttempts are passed', () => {
    const fastClassicMul: AttemptRecord[] = Array.from({ length: 10 }, (_, i) => ({
      id: `cm-${i}`,
      sessionId: 'classic-hist',
      index: i,
      timestamp: 1000 + i,
      mode: 'classic',
      op: 'mul',
      kind: 'standard',
      display: '3 × 8',
      canonicalKey: 'mul|standard|3/1|8/1|24/1',
      left: serializeRational(fromInt(3)),
      right: serializeRational(fromInt(8)),
      eqResult: serializeRational(fromInt(24)),
      answer: serializeRational(fromInt(24)),
      integerOnly: true,
      acceptedForms: ['24'],
      patternTags: ['mul:x3'],
      primaryTag: 'mul:x3',
      elapsedInSessionMs: i * 600,
      totalMs: 550,
      thinkMs: 400,
      typeMs: 150,
      wrongAttempts: [],
      correct: true,
      timedOut: false,
      stalled: false,
      hintUsed: false,
      backspaceCount: 0,
    }));

    const missingOpQ: Question = {
      id: 'mo-1',
      canonicalKey: 'mul|missing_left|4/1|57/1|228/1',
      mode: 'pattern_drill',
      op: 'mul',
      kind: 'missing_left',
      left: fromInt(4),
      right: fromInt(57),
      eqResult: fromInt(228),
      answer: fromInt(4),
      integerOnly: true,
      display: '? × 57 = 228',
      acceptedForms: ['4'],
      patternTags: ['quant:missing_op'],
      primaryTag: 'quant:missing_op',
    };
    const ctx = makeCtx([missingOpQ]);
    let s = createSessionState('s-mo', { ...classicConfig, mode: 'pattern_drill', targetPattern: 'quant:missing_op' });
    s = transitionSession(s, { type: 'START', nowMs: 0, wallNowMs: 5000 }, ctx).state;
    // 1120ms is > 1.8 * 550ms Classic median, but MUST NOT be flagged as a stall for Quant missing_op
    s = transitionSession(s, { type: 'KEYSTROKE', value: '4', inputKind: 'insert', nowMs: 1120, wallNowMs: 6120 }, ctx).state;
    const { attempts: unscoped } = finalizeSession(s, { mul: 550 }, 550, fastClassicMul);
    expect(unscoped[0]!.stalled).toBe(false);

    // With 5 fast Quant missing_op solves (~1000ms), a 2500ms solve (> 1.8 * 1000ms) IS flagged as a stall
    const fastMissingOps: AttemptRecord[] = Array.from({ length: 5 }, (_, i) => ({
      ...unscoped[0]!,
      id: `mo-h-${i}`,
      timestamp: 2000 + i,
      totalMs: 1000,
      thinkMs: 800,
      typeMs: 200,
      stalled: false,
    }));
    let sSlow = createSessionState('s-mo-slow', { ...classicConfig, mode: 'pattern_drill', targetPattern: 'quant:missing_op' });
    sSlow = transitionSession(sSlow, { type: 'START', nowMs: 0, wallNowMs: 9000 }, ctx).state;
    sSlow = transitionSession(sSlow, { type: 'KEYSTROKE', value: '4', inputKind: 'insert', nowMs: 2500, wallNowMs: 11_500 }, ctx).state;
    const { attempts: slowRes } = finalizeSession(sSlow, { mul: 550 }, 550, [...fastClassicMul, ...fastMissingOps]);
    expect(slowRes[0]!.stalled).toBe(true);
  });
});
