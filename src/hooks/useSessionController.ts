import { useCallback, useEffect, useRef, useState } from 'react';
import { selectBanditArm } from '../engine/bandit';
import {
  generate80In8Question,
  generateClassicQuestion,
  generateForPattern,
  generateQuantSprintQuestion,
  questionFromSerialized,
  type CooldownBuffer,
} from '../engine/generators';
import { deserializeRational } from '../engine/rational';
import { createRuntimeRng } from '../engine/rng';
import {
  createSessionState,
  finalizeSession,
  transitionSession,
  type SessionState,
  type TransitionContext,
} from '../engine/sessionFsm';
import type {
  AttemptRecord,
  Operation,
  Question,
  SessionConfig,
  SessionRecord,
} from '../engine/types';

function makeSessionId(): string {
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface ControllerArgs {
  config: SessionConfig;
  allAttempts: readonly AttemptRecord[];
  sessionCount: number;
  totalDurationMs: number;
  opMedians: Partial<Record<Operation, number>>;
  globalMedian: number | null;
  replayQuestions: readonly Question[];
  onComplete: (session: SessionRecord, attempts: readonly AttemptRecord[]) => Promise<void>;
}

export function buildSlowestReplayQuestions(attempts: readonly AttemptRecord[], limit = 20): Question[] {
  const candidates = [...attempts]
    .filter((a) => a.totalMs > 0)
    .sort((a, b) => b.totalMs - a.totalMs);
  const seen = new Set<string>();
  const out: Question[] = [];
  for (const a of candidates) {
    if (seen.has(a.canonicalKey)) continue;
    seen.add(a.canonicalKey);
    out.push(
      questionFromSerialized({
        id: `replay-${out.length + 1}`,
        canonicalKey: a.canonicalKey,
        op: a.op,
        kind: a.kind,
        left: deserializeRational(a.left),
        right: deserializeRational(a.right),
        eqResult: deserializeRational(a.eqResult),
        answer: deserializeRational(a.answer),
        integerOnly: a.integerOnly,
        display: a.display,
        acceptedForms: a.acceptedForms,
        patternTags: a.patternTags,
        primaryTag: a.primaryTag,
      }),
    );
    if (out.length >= limit) break;
  }
  return out;
}

export function buildNearMissReplayQuestions(attempts: readonly AttemptRecord[], limit = 20): Question[] {
  const candidates = [...attempts].sort((a, b) => {
    const wrongDiff = (b.wrongAttempts.length > 0 ? 1 : 0) - (a.wrongAttempts.length > 0 ? 1 : 0);
    if (wrongDiff !== 0) return wrongDiff;
    if (b.thinkMs !== a.thinkMs) return b.thinkMs - a.thinkMs;
    return b.totalMs - a.totalMs;
  });
  const seen = new Set<string>();
  const out: Question[] = [];
  for (const a of candidates) {
    if (seen.has(a.canonicalKey)) continue;
    seen.add(a.canonicalKey);
    out.push(
      questionFromSerialized({
        id: `replay-nm-${out.length + 1}`,
        canonicalKey: a.canonicalKey,
        op: a.op,
        kind: a.kind,
        left: deserializeRational(a.left),
        right: deserializeRational(a.right),
        eqResult: deserializeRational(a.eqResult),
        answer: deserializeRational(a.answer),
        integerOnly: a.integerOnly,
        display: a.display,
        acceptedForms: a.acceptedForms,
        patternTags: a.patternTags,
        primaryTag: a.primaryTag,
      }),
    );
    if (out.length >= limit) break;
  }
  return out;
}

export function useSessionController({
  config,
  allAttempts,
  sessionCount,
  totalDurationMs,
  opMedians,
  globalMedian,
  replayQuestions,
  onComplete,
}: ControllerArgs) {
  const [state, setState] = useState<SessionState>(() =>
    createSessionState(makeSessionId(), config),
  );
  const [lastReport, setLastReport] = useState<{
    session: SessionRecord;
    attempts: AttemptRecord[];
  } | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const configRef = useRef(config);
  configRef.current = config;
  const rngRef = useRef(createRuntimeRng());
  const attemptsRef = useRef(allAttempts);
  attemptsRef.current = allAttempts;
  const opMediansRef = useRef(opMedians);
  opMediansRef.current = opMedians;
  const globalMedianRef = useRef(globalMedian);
  globalMedianRef.current = globalMedian;
  const replayRef = useRef(replayQuestions);
  replayRef.current = replayQuestions;
  const sessionCountRef = useRef(sessionCount);
  sessionCountRef.current = sessionCount;
  const totalDurationRef = useRef(totalDurationMs);
  totalDurationRef.current = totalDurationMs;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Keep IDLE session state aligned with config hydration or policy updates
  useEffect(() => {
    if (stateRef.current.status !== 'IDLE') return;
    if (stateRef.current.config === config) return;
    const fresh = createSessionState(makeSessionId(), config);
    stateRef.current = fresh;
    setState(fresh);
  }, [config]);

  const makeCtx = useCallback(
    (activeConfig: SessionConfig): TransitionContext => ({
      nextQuestion: (
        cooldown: CooldownBuffer,
        index: number,
        sessionAttempts: readonly AttemptRecord[] = [],
      ) => {
        const rng = rngRef.current;
        if (activeConfig.mode === 'classic') {
          return generateClassicQuestion(activeConfig.classicBounds, rng, cooldown, 'classic');
        }
        if (activeConfig.mode === 'quant_sprint') {
          return generateQuantSprintQuestion(rng, cooldown);
        }
        if (activeConfig.mode === 'quant_80_in_8') {
          return generate80In8Question(rng, cooldown, activeConfig.choiceMode);
        }
        if (activeConfig.mode === 'adaptive_bandit') {
          const liveAttempts =
            sessionAttempts.length > 0
              ? [...attemptsRef.current, ...sessionAttempts]
              : attemptsRef.current;
          const arm = selectBanditArm(
            liveAttempts,
            activeConfig.banditPolicy,
            rng,
            undefined,
            sessionCountRef.current,
            totalDurationRef.current,
            Date.now(),
          );
          return generateForPattern(arm, rng, cooldown, 'adaptive_bandit');
        }
        if (activeConfig.mode === 'pattern_drill') {
          const target = activeConfig.targetPattern ?? 'mul:x8';
          return generateForPattern(target, rng, cooldown, 'pattern_drill');
        }
        // replay_slowest
        const q = replayRef.current[index] ?? null;
        return q;
      },
    }),
    [],
  );

  const handleEffects = useCallback(
    (nextState: SessionState, aborted: boolean) => {
      if (aborted) {
        setLastReport(null);
        return;
      }
      const finalized = finalizeSession(
        nextState,
        opMediansRef.current,
        globalMedianRef.current,
        attemptsRef.current,
      );
      setLastReport(finalized);
      void onCompleteRef.current(finalized.session, finalized.attempts);
    },
    [],
  );

  const start = useCallback(
    (overrideConfig?: SessionConfig) => {
      const targetConfig = overrideConfig ?? configRef.current;
      const fresh = createSessionState(makeSessionId(), targetConfig);
      const res = transitionSession(
        fresh,
        { type: 'START', nowMs: performance.now(), wallNowMs: Date.now() },
        makeCtx(targetConfig),
      );
      setLastReport(null);
      stateRef.current = res.state;
      setState(res.state);
    },
    [makeCtx],
  );

  const reset = useCallback((overrideConfig?: SessionConfig) => {
    const targetConfig = overrideConfig ?? configRef.current;
    const fresh = createSessionState(makeSessionId(), targetConfig);
    setLastReport(null);
    stateRef.current = fresh;
    setState(fresh);
  }, []);

  const syncConfig = useCallback((nextConfig: SessionConfig) => {
    if (stateRef.current.status === 'RUNNING') return;
    const fresh = createSessionState(makeSessionId(), nextConfig);
    stateRef.current = fresh;
    setState(fresh);
  }, []);

  const onKeystroke = useCallback(
    (value: string, inputKind: 'insert' | 'delete' | 'clear') => {
      const cur = stateRef.current;
      if (cur.status !== 'RUNNING') return;
      const res = transitionSession(
        cur,
        {
          type: 'KEYSTROKE',
          value,
          inputKind,
          nowMs: performance.now(),
          wallNowMs: Date.now(),
        },
        makeCtx(cur.config),
      );
      stateRef.current = res.state;
      setState(res.state);
      for (const eff of res.effects) {
        if (eff.type === 'SESSION_FINISHED') {
          handleEffects(res.state, eff.aborted);
        }
      }
    },
    [handleEffects, makeCtx],
  );

  const onSubmit = useCallback(
    (raw?: string) => {
      const cur = stateRef.current;
      if (cur.status !== 'RUNNING') return;
      const res = transitionSession(
        cur,
        {
          type: 'SUBMIT',
          ...(raw !== undefined ? { raw } : {}),
          nowMs: performance.now(),
          wallNowMs: Date.now(),
        },
        makeCtx(cur.config),
      );
      stateRef.current = res.state;
      setState(res.state);
      for (const eff of res.effects) {
        if (eff.type === 'SESSION_FINISHED') {
          handleEffects(res.state, eff.aborted);
        }
      }
    },
    [handleEffects, makeCtx],
  );

  const finish = useCallback(() => {
    const cur = stateRef.current;
    if (cur.status !== 'RUNNING') return;
    const res = transitionSession(
      cur,
      { type: 'FINISH', nowMs: performance.now(), wallNowMs: Date.now() },
      makeCtx(cur.config),
    );
    stateRef.current = res.state;
    setState(res.state);
    for (const eff of res.effects) {
      if (eff.type === 'SESSION_FINISHED') {
        handleEffects(res.state, eff.aborted);
      }
    }
  }, [handleEffects, makeCtx]);

  const abort = useCallback(() => {
    const cur = stateRef.current;
    if (cur.status !== 'RUNNING') return;
    const res = transitionSession(
      cur,
      { type: 'ABORT', nowMs: performance.now(), wallNowMs: Date.now() },
      makeCtx(cur.config),
    );
    stateRef.current = res.state;
    setState(res.state);
    setLastReport(null);
  }, [makeCtx]);

  const markHintUsed = useCallback(() => {
    const cur = stateRef.current;
    if (cur.status !== 'RUNNING') return;
    const res = transitionSession(cur, { type: 'HINT_USED' }, makeCtx(cur.config));
    stateRef.current = res.state;
    setState(res.state);
  }, [makeCtx]);

  // Smooth timer tick strictly while RUNNING
  useEffect(() => {
    if (state.status !== 'RUNNING') return;
    const id = window.setInterval(() => {
      const cur = stateRef.current;
      if (cur.status !== 'RUNNING') return;
      const res = transitionSession(
        cur,
        { type: 'TICK', nowMs: performance.now(), wallNowMs: Date.now() },
        makeCtx(cur.config),
      );
      if (res.state !== cur) {
        stateRef.current = res.state;
        setState(res.state);
        for (const eff of res.effects) {
          if (eff.type === 'SESSION_FINISHED') {
            handleEffects(res.state, eff.aborted);
          }
        }
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [state.status, makeCtx, handleEffects]);

  return {
    state,
    lastReport,
    start,
    reset,
    syncConfig,
    onKeystroke,
    onSubmit,
    finish,
    abort,
    markHintUsed,
  };
}
