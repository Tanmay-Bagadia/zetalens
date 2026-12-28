import { computeFatigueSplits, computeStallBaselineMs, STALL_MULTIPLIER, median } from './analytics';
import { MIN_SAMPLES_FOR_STATS } from './config';
import { makeCooldownBuffer, pushCooldown, type CooldownBuffer } from './generators';
import { answersEqual, isValidAnswerPrefix, serializeRational } from './rational';
import type {
  AttemptRecord,
  Operation,
  Question,
  SessionConfig,
  SessionRecord,
} from './types';

export type FsmStatus = 'IDLE' | 'RUNNING' | 'FINISHED';

export interface SessionState {
  readonly status: FsmStatus;
  readonly sessionId: string;
  readonly config: SessionConfig;
  readonly startedAtMs: number | null;
  readonly endedAtMs: number | null;
  readonly wallStartedAt: number | null;
  readonly wallEndedAt: number | null;
  readonly remainingMs: number | null;
  readonly elapsedMs: number;
  readonly currentQuestion: Question | null;
  readonly shownAtMs: number | null;
  readonly firstKeystrokeMs: number | null; // Strictly write-once per question
  readonly input: string;
  readonly shrinking: boolean;
  readonly wrongAttempts: readonly string[];
  readonly backspaceCount: number;
  readonly hintUsed: boolean;
  readonly attempts: readonly AttemptRecord[];
  readonly cooldown: CooldownBuffer;
  readonly aborted: boolean;
  readonly lastFeedback: 'none' | 'correct' | 'wrong';
}

export type SessionEvent =
  | { readonly type: 'START'; readonly nowMs: number; readonly wallNowMs: number }
  | {
      readonly type: 'KEYSTROKE';
      readonly value: string;
      readonly inputKind: 'insert' | 'delete' | 'clear';
      readonly nowMs: number;
      readonly wallNowMs: number;
    }
  | {
      readonly type: 'SUBMIT';
      readonly raw?: string;
      readonly nowMs: number;
      readonly wallNowMs: number;
    }
  | { readonly type: 'TICK'; readonly nowMs: number; readonly wallNowMs: number }
  | { readonly type: 'HINT_USED' }
  | { readonly type: 'FINISH'; readonly nowMs: number; readonly wallNowMs: number }
  | { readonly type: 'ABORT'; readonly nowMs: number; readonly wallNowMs: number }
  | { readonly type: 'RESET'; readonly sessionId: string; readonly config?: SessionConfig };

export interface TransitionEffect {
  readonly type: 'SESSION_FINISHED';
  readonly aborted: boolean;
}

export interface TransitionContext {
  readonly nextQuestion: (
    cooldown: CooldownBuffer,
    index: number,
    sessionAttempts?: readonly AttemptRecord[],
  ) => Question | null;
}

export function createSessionState(sessionId: string, config: SessionConfig): SessionState {
  return {
    status: 'IDLE',
    sessionId,
    config,
    startedAtMs: null,
    endedAtMs: null,
    wallStartedAt: null,
    wallEndedAt: null,
    remainingMs: config.durationMs,
    elapsedMs: 0,
    currentQuestion: null, // Strictly NO Q1 preview in IDLE
    shownAtMs: null,
    firstKeystrokeMs: null,
    input: '',
    shrinking: false,
    wrongAttempts: [],
    backspaceCount: 0,
    hintUsed: false,
    attempts: [],
    cooldown: makeCooldownBuffer(),
    aborted: false,
    lastFeedback: 'none',
  };
}

function recordAttempt(params: {
  state: SessionState;
  question: Question;
  resolvedAtMs: number;
  wallNowMs: number;
  correct: boolean;
  timedOut: boolean;
  wrongAttempts: readonly string[];
  submitted?: string;
}): AttemptRecord {
  const shownAt = params.state.shownAtMs ?? params.resolvedAtMs;
  const totalMs = Math.max(0, Math.round(params.resolvedAtMs - shownAt));
  const firstKey = params.state.firstKeystrokeMs;
  const rawThink = firstKey === null ? totalMs : Math.max(0, Math.round(firstKey - shownAt));
  const thinkMs = Math.min(totalMs, rawThink);
  // Guarantee exact invariant: thinkMs + typeMs === totalMs
  const typeMs = totalMs - thinkMs;
  const startedAt = params.state.startedAtMs ?? shownAt;
  const elapsedInSessionMs = Math.max(0, Math.round(shownAt - startedAt));

  return {
    id: `${params.state.sessionId}-q${params.state.attempts.length + 1}`,
    sessionId: params.state.sessionId,
    index: params.state.attempts.length,
    timestamp: params.wallNowMs,
    mode: params.question.mode,
    op: params.question.op,
    kind: params.question.kind,
    display: params.question.display,
    canonicalKey: params.question.canonicalKey,
    left: serializeRational(params.question.left),
    right: serializeRational(params.question.right),
    eqResult: serializeRational(params.question.eqResult),
    answer: serializeRational(params.question.answer),
    integerOnly: params.question.integerOnly,
    acceptedForms: [...params.question.acceptedForms],
    patternTags: [...params.question.patternTags],
    primaryTag: params.question.primaryTag,
    elapsedInSessionMs,
    totalMs,
    thinkMs,
    typeMs,
    wrongAttempts: [...params.wrongAttempts],
    ...(params.submitted !== undefined ? { submitted: params.submitted } : {}),
    correct: params.correct,
    timedOut: params.timedOut,
    stalled: false, // Finalized against user op medians via finalizeAttempts
    hintUsed: params.state.hintUsed,
    backspaceCount: params.state.backspaceCount,
  };
}

function advanceAfterAttempt(
  state: SessionState,
  attempt: AttemptRecord,
  nowMs: number,
  wallNowMs: number,
  ctx: TransitionContext,
  feedback: 'correct' | 'wrong',
): { state: SessionState; effects: TransitionEffect[] } {
  const attempts = [...state.attempts, attempt];
  const limit = state.config.questionLimit;
  const elapsedMs = state.startedAtMs !== null ? Math.max(0, Math.round(nowMs - state.startedAtMs)) : 0;
  const remainingMs =
    state.config.durationMs !== null ? Math.max(0, state.config.durationMs - elapsedMs) : null;

  const hitLimit = limit !== null && attempts.length >= limit;
  const nextQ = hitLimit ? null : ctx.nextQuestion(state.cooldown, attempts.length, attempts);

  if (hitLimit || nextQ === null) {
    return {
      state: {
        ...state,
        status: 'FINISHED',
        endedAtMs: nowMs,
        wallEndedAt: wallNowMs,
        remainingMs,
        elapsedMs,
        currentQuestion: null,
        shownAtMs: null,
        firstKeystrokeMs: null,
        input: '',
        shrinking: false,
        wrongAttempts: [],
        backspaceCount: 0,
        hintUsed: false,
        attempts,
        lastFeedback: feedback,
      },
      effects: [{ type: 'SESSION_FINISHED', aborted: false }],
    };
  }

  return {
    state: {
      ...state,
      remainingMs,
      elapsedMs,
      currentQuestion: nextQ,
      shownAtMs: nowMs,
      firstKeystrokeMs: null,
      input: '',
      shrinking: false,
      wrongAttempts: [],
      backspaceCount: 0,
      hintUsed: false,
      attempts,
      cooldown: pushCooldown(state.cooldown, nextQ.canonicalKey),
      lastFeedback: feedback,
    },
    effects: [],
  };
}

function captureWrongPeak(
  prevInput: string,
  shrinking: boolean,
  wrongAttempts: readonly string[],
  question: Question,
): readonly string[] {
  if (shrinking || prevInput.length === 0) return wrongAttempts;
  if (isValidAnswerPrefix(prevInput, question.answer, question.integerOnly)) return wrongAttempts;
  const last = wrongAttempts.length > 0 ? wrongAttempts[wrongAttempts.length - 1] : null;
  if (last === prevInput) return wrongAttempts;
  return [...wrongAttempts, prevInput];
}

export function transitionSession(
  state: SessionState,
  event: SessionEvent,
  ctx: TransitionContext,
): { state: SessionState; effects: TransitionEffect[] } {
  if (event.type === 'RESET') {
    return {
      state: createSessionState(event.sessionId, event.config ?? state.config),
      effects: [],
    };
  }

  if (event.type === 'START') {
    if (state.status !== 'IDLE') {
      return { state, effects: [] };
    }
    const firstQ = ctx.nextQuestion(state.cooldown, 0, state.attempts);
    if (firstQ === null) {
      return { state, effects: [] };
    }
    return {
      state: {
        ...state,
        status: 'RUNNING',
        startedAtMs: event.nowMs,
        endedAtMs: null,
        wallStartedAt: event.wallNowMs,
        wallEndedAt: null,
        remainingMs: state.config.durationMs,
        elapsedMs: 0,
        currentQuestion: firstQ,
        shownAtMs: event.nowMs,
        firstKeystrokeMs: null,
        input: '',
        shrinking: false,
        wrongAttempts: [],
        backspaceCount: 0,
        hintUsed: false,
        attempts: [],
        cooldown: pushCooldown(state.cooldown, firstQ.canonicalKey),
        aborted: false,
        lastFeedback: 'none',
      },
      effects: [],
    };
  }

  if (state.status !== 'RUNNING') {
    return { state, effects: [] };
  }

  if (event.type === 'HINT_USED') {
    return {
      state: { ...state, hintUsed: true },
      effects: [],
    };
  }

  if (event.type === 'FINISH') {
    const elapsedMs = state.startedAtMs !== null ? Math.max(0, Math.round(event.nowMs - state.startedAtMs)) : 0;
    if (state.attempts.length === 0) {
      return {
        state: {
          ...state,
          status: 'FINISHED',
          endedAtMs: event.nowMs,
          wallEndedAt: event.wallNowMs,
          elapsedMs,
          currentQuestion: null,
          input: '',
          aborted: true,
        },
        effects: [{ type: 'SESSION_FINISHED', aborted: true }],
      };
    }
    return {
      state: {
        ...state,
        status: 'FINISHED',
        endedAtMs: event.nowMs,
        wallEndedAt: event.wallNowMs,
        elapsedMs,
        currentQuestion: null,
        input: '',
        aborted: false,
      },
      effects: [{ type: 'SESSION_FINISHED', aborted: false }],
    };
  }

  if (event.type === 'ABORT') {
    return {
      state: {
        ...state,
        status: 'FINISHED',
        endedAtMs: event.nowMs,
        wallEndedAt: event.wallNowMs,
        elapsedMs: state.startedAtMs !== null ? Math.max(0, Math.round(event.nowMs - state.startedAtMs)) : 0,
        currentQuestion: null,
        input: '',
        aborted: true,
      },
      effects: [{ type: 'SESSION_FINISHED', aborted: true }],
    };
  }

  if (event.type === 'TICK') {
    const elapsedMs = state.startedAtMs !== null ? Math.max(0, Math.round(event.nowMs - state.startedAtMs)) : 0;
    if (state.config.durationMs === null) {
      return {
        state: { ...state, elapsedMs },
        effects: [],
      };
    }
    const remainingMs = Math.max(0, state.config.durationMs - elapsedMs);
    if (remainingMs > 0) {
      return {
        state: { ...state, elapsedMs, remainingMs },
        effects: [],
      };
    }
    // Capture unfinished active question as timeout at t = 0
    const q = state.currentQuestion;
    const attempts =
      q !== null
        ? [
            ...state.attempts,
            recordAttempt({
              state,
              question: q,
              resolvedAtMs: event.nowMs,
              wallNowMs: event.wallNowMs,
              correct: false,
              timedOut: true,
              wrongAttempts: captureWrongPeak(state.input, state.shrinking, state.wrongAttempts, q),
              ...(state.input.length > 0 ? { submitted: state.input } : {}),
            }),
          ]
        : state.attempts;

    return {
      state: {
        ...state,
        status: 'FINISHED',
        endedAtMs: event.nowMs,
        wallEndedAt: event.wallNowMs,
        elapsedMs,
        remainingMs: 0,
        currentQuestion: null,
        input: '',
        attempts,
      },
      effects: [{ type: 'SESSION_FINISHED', aborted: false }],
    };
  }

  if (event.type === 'KEYSTROKE') {
    const q = state.currentQuestion;
    if (q === null) return { state, effects: [] };

    const nextValue = event.value;
    // Strictly write-once per question: never clear/reset on full backspace
    const nextFirstKey =
      state.firstKeystrokeMs !== null
        ? state.firstKeystrokeMs
        : nextValue.length > 0
          ? event.nowMs
          : null;

    let wrongAttempts = state.wrongAttempts;
    let shrinking = state.shrinking;
    let backspaceCount = state.backspaceCount;

    if (event.inputKind === 'delete' || event.inputKind === 'clear' || nextValue.length < state.input.length) {
      backspaceCount += 1;
      wrongAttempts = captureWrongPeak(state.input, state.shrinking, state.wrongAttempts, q);
      shrinking = true;
    } else if (nextValue.length > state.input.length) {
      shrinking = false;
    }

    const updatedState: SessionState = {
      ...state,
      input: nextValue,
      firstKeystrokeMs: nextFirstKey,
      wrongAttempts,
      shrinking,
      backspaceCount,
      lastFeedback: 'none',
    };

    // 80-in-8 uses explicit Enter commit (or 1-4 choice SUBMIT), never auto-advance
    if (state.config.mode === 'quant_80_in_8') {
      return { state: updatedState, effects: [] };
    }

    // Zero-latency auto-advance on exact Rational match
    if (answersEqual(nextValue, q.answer, q.integerOnly)) {
      const attempt = recordAttempt({
        state: updatedState,
        question: q,
        resolvedAtMs: event.nowMs,
        wallNowMs: event.wallNowMs,
        correct: true,
        timedOut: false,
        wrongAttempts,
        submitted: nextValue,
      });
      return advanceAfterAttempt(updatedState, attempt, event.nowMs, event.wallNowMs, ctx, 'correct');
    }

    return { state: updatedState, effects: [] };
  }

  // SUBMIT (explicit Enter or choice key for 80-in-8)
  const q = state.currentQuestion;
  if (q === null) return { state, effects: [] };
  const raw = (event.raw ?? state.input).trim();

  // Safety guard: ignore Enter on empty input in 80-in-8 (no accidental -1 on double-tap)
  if (raw.length === 0) {
    return { state, effects: [] };
  }

  const nextFirstKey = state.firstKeystrokeMs !== null ? state.firstKeystrokeMs : event.nowMs;
  const isCorrect = answersEqual(raw, q.answer, q.integerOnly);
  const wrongAttempts = isCorrect
    ? state.wrongAttempts
    : state.wrongAttempts[state.wrongAttempts.length - 1] === raw
      ? state.wrongAttempts
      : [...state.wrongAttempts, raw];

  const updatedState: SessionState = {
    ...state,
    firstKeystrokeMs: nextFirstKey,
    input: raw,
    wrongAttempts,
  };

  const attempt = recordAttempt({
    state: updatedState,
    question: q,
    resolvedAtMs: event.nowMs,
    wallNowMs: event.wallNowMs,
    correct: isCorrect,
    timedOut: false,
    wrongAttempts,
    submitted: raw,
  });

  return advanceAfterAttempt(
    updatedState,
    attempt,
    event.nowMs,
    event.wallNowMs,
    ctx,
    isCorrect ? 'correct' : 'wrong',
  );
}

/** Stamps stall flags onto a session's attempts using personal empirical medians (no arbitrary ms cutoff). */
export function finalizeSession(
  state: SessionState,
  historicalOpMedians: Partial<Record<Operation, number>>,
  historicalGlobalMedian: number | null = null,
  historicalAttempts?: readonly AttemptRecord[],
): { session: SessionRecord; attempts: AttemptRecord[] } {
  const sessionSolvedVals = state.attempts
    .filter((a) => a.correct && !a.timedOut)
    .map((a) => a.totalMs);
  const sessionMedian =
    sessionSolvedVals.length >= MIN_SAMPLES_FOR_STATS
      ? Math.round(median(sessionSolvedVals))
      : null;

  let stamped: AttemptRecord[];
  if (historicalAttempts !== undefined) {
    const pool = [...historicalAttempts, ...state.attempts];
    const baselineCache = new Map<string, number | null>();
    stamped = state.attempts.map((a) => {
      const cacheKey = `${a.primaryTag}|${a.op}`;
      let refMedian = baselineCache.get(cacheKey);
      if (refMedian === undefined) {
        refMedian = computeStallBaselineMs(pool, a);
        baselineCache.set(cacheKey, refMedian);
      }
      const stalled = refMedian !== null ? a.totalMs > refMedian * STALL_MULTIPLIER : false;
      return stalled === a.stalled ? a : { ...a, stalled };
    });
  } else {
    stamped = state.attempts.map((a) => {
      const refMedian = historicalOpMedians[a.op] ?? historicalGlobalMedian ?? sessionMedian;
      const stalled = refMedian !== null ? a.totalMs > refMedian * STALL_MULTIPLIER : false;
      return stalled === a.stalled ? a : { ...a, stalled };
    });
  }

  const correctCount = stamped.filter((a) => a.correct).length;
  const timeoutCount = stamped.filter((a) => a.timedOut).length;
  const wrongCount = stamped.filter((a) => !a.correct && !a.timedOut).length;
  const netScore =
    state.config.mode === 'quant_80_in_8' ? correctCount - wrongCount : correctCount;

  const solved = stamped.filter((a) => a.correct);
  const totalValues = solved.map((a) => a.totalMs);
  const thinkValues = solved.map((a) => a.thinkMs);
  const typeValues = solved.map((a) => a.typeMs);
  const meanTotalMs =
    totalValues.length > 0
      ? Math.round(totalValues.reduce((acc, v) => acc + v, 0) / totalValues.length)
      : 0;

  const actualElapsedMs =
    state.startedAtMs !== null && state.endedAtMs !== null
      ? Math.max(1000, Math.round(state.endedAtMs - state.startedAtMs))
      : Math.max(1000, state.elapsedMs);
  const effectiveDurationMs =
    state.config.durationMs !== null
      ? Math.min(state.config.durationMs, actualElapsedMs)
      : actualElapsedMs;
  const fatigueSplits = computeFatigueSplits(stamped, effectiveDurationMs, 30);
  const stallCount = stamped.filter((a) => a.stalled).length;
  const attempted = correctCount + wrongCount;
  const accuracy = attempted > 0 ? correctCount / attempted : 0;

  const session: SessionRecord = {
    id: state.sessionId,
    startedAt: state.wallStartedAt ?? Date.now(),
    endedAt: state.wallEndedAt ?? Date.now(),
    config: state.config,
    totalQuestions: stamped.length,
    correctCount,
    wrongCount,
    timeoutCount,
    netScore,
    medianTotalMs: Math.round(median(totalValues)),
    meanTotalMs,
    medianThinkMs: Math.round(median(thinkValues)),
    medianTypeMs: Math.round(median(typeValues)),
    stallCount,
    accuracy,
    fatigueSplits,
  };

  return { session, attempts: stamped };
}
