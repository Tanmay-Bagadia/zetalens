import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isDefaultClassicBounds } from '../engine/benchmarks';
import { PATTERN_LABELS, DRILLABLE_PATTERNS } from '../engine/classifier';
import { getMethodsForQuestion } from '../engine/methods/registry';
import { isTerminatingDecimal } from '../engine/rational';
import type { SessionState } from '../engine/sessionFsm';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type BanditPolicy,
  type ClassicBounds,
  type DrillStyle,
  type GameMode,
  type PatternTag,
  type SessionConfig,
  type SessionRecord,
} from '../engine/types';
import { CustomRangesPanel } from '../components/CustomRangesPanel';
import { ChevronIcon } from '../components/Icons';
import { MobileMathKeypad } from '../components/MobileMathKeypad';
import { SessionReport } from '../components/SessionReport';

interface PlayViewProps {
  config: SessionConfig;
  onConfigChange: (next: SessionConfig) => void;
  sessionState: SessionState;
  lastReport: { session: SessionRecord; attempts: AttemptRecord[] } | null;
  historicalAttempts: readonly AttemptRecord[];
  starredMethods: Record<string, string>;
  onToggleStar: (patternKey: string, methodId: string) => void;
  onStart: (override?: SessionConfig) => void;
  onReset: (override?: SessionConfig) => void;
  onKeystroke: (value: string, inputKind: 'insert' | 'delete' | 'clear') => void;
  onSubmit: (raw?: string) => void;
  onFinish: () => void;
  onAbort: () => void;
  onMarkHintUsed: () => void;
  onReplaySlowest: () => void;
  onReplayNearMisses?: (nearMissAttempts: readonly AttemptRecord[]) => void;
  onDrillPattern: (tag: PatternTag) => void;
  onSaveBounds: (bounds: ClassicBounds) => void;
  onSaveDuration: (sec: number) => void;
  onSaveChoiceMode: (enabled: boolean) => void;
  onSaveBanditPolicy: (policy: BanditPolicy) => void;
}

const DURATION_PRESETS = [30, 60, 120, 180, 300] as const;

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayView({
  config,
  onConfigChange,
  sessionState,
  lastReport,
  historicalAttempts,
  starredMethods,
  onToggleStar,
  onStart,
  onReset,
  onKeystroke,
  onSubmit,
  onFinish,
  onAbort,
  onMarkHintUsed,
  onReplaySlowest,
  onReplayNearMisses,
  onDrillPattern,
  onSaveBounds,
  onSaveDuration,
  onSaveChoiceMode,
  onSaveBanditPolicy,
}: PlayViewProps) {
  const [rangesOpen, setRangesOpen] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<null | 'exit' | 'restart'>(null);
  const [isCoarsePointer, setIsCoarsePointer] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches : false,
  );
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 640
      : false,
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  const keyKindRef = useRef<'insert' | 'delete' | 'clear'>('insert');
  const activeQIdRef = useRef<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  const isRunning = sessionState.status === 'RUNNING';
  const isFinished = sessionState.status === 'FINISHED' && !sessionState.aborted && lastReport !== null;
  const isReady =
    sessionState.status === 'IDLE' || (sessionState.status === 'FINISHED' && sessionState.aborted);
  const is80 = config.mode === 'quant_80_in_8';
  const hasCustomBounds =
    config.mode === 'classic' && !isDefaultClassicBounds(config.classicBounds);
  const isDeliberate =
    (config.mode === 'adaptive_bandit' || config.mode === 'pattern_drill') &&
    config.drillStyle === 'deliberate';

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const update = () => {
      setIsCoarsePointer(mq.matches);
      setIsMobileViewport(mq.matches || window.innerWidth <= 640);
    };
    update();
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  const currentQuestion = sessionState.currentQuestion;
  const useMathKeypad =
    isRunning &&
    isMobileViewport &&
    !(is80 && config.choiceMode) &&
    currentQuestion !== null &&
    (config.mode === 'quant_sprint' ||
      (is80 && !config.choiceMode) ||
      !currentQuestion.integerOnly);
  const suppressOsKeyboard = useMathKeypad && isCoarsePointer;

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  }, []);

  const requestAbort = useCallback(() => {
    if (sessionState.attempts.length >= 5 && pendingConfirm !== 'exit') {
      setPendingConfirm('exit');
      clearConfirmTimer();
      confirmTimerRef.current = window.setTimeout(() => {
        setPendingConfirm(null);
        confirmTimerRef.current = null;
      }, 3000);
      return;
    }
    clearConfirmTimer();
    setPendingConfirm(null);
    onAbort();
    window.setTimeout(() => startBtnRef.current?.focus(), 0);
  }, [sessionState.attempts.length, pendingConfirm, clearConfirmTimer, onAbort]);

  const requestRestart = useCallback(() => {
    if (sessionState.attempts.length >= 1 && pendingConfirm !== 'restart') {
      setPendingConfirm('restart');
      clearConfirmTimer();
      confirmTimerRef.current = window.setTimeout(() => {
        setPendingConfirm(null);
        confirmTimerRef.current = null;
      }, 3000);
      return;
    }
    clearConfirmTimer();
    setPendingConfirm(null);
    onStart();
  }, [sessionState.attempts.length, pendingConfirm, clearConfirmTimer, onStart]);

  // Reset hint, pendingConfirm, and DOM input cleanly whenever question changes (stops transition bleed)
  useEffect(() => {
    setShowHint(false);
    setPendingConfirm(null);
    clearConfirmTimer();
    activeQIdRef.current = currentQuestion?.id ?? null;
    if (inputRef.current && inputRef.current.value !== '') {
      inputRef.current.value = '';
    }
  }, [currentQuestion?.id, clearConfirmTimer]);

  // Cleanup exit timer on unmount
  useEffect(() => () => clearConfirmTimer(), [clearConfirmTimer]);

  // Autofocus answer input immediately when entering RUNNING (desktop / hardware keyboard)
  useEffect(() => {
    if (isRunning && !(is80 && config.choiceMode) && !suppressOsKeyboard) {
      inputRef.current?.focus();
    }
  }, [isRunning, is80, config.choiceMode, suppressOsKeyboard, currentQuestion?.id]);

  // Global keyboard controls respecting Tab accessibility revision
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      // Alt+R restarts cleanly from IDLE or FINISHED (preserving native Tab traversal)
      if (e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        if (isRunning) {
          requestRestart();
        } else {
          onReset();
        }
        return;
      }

      if (isReady) {
        if ((e.key === ' ' || e.key === 'Enter') && !inEditable && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          onStart();
        }
        return;
      }

      if (isRunning) {
        if (e.key === 'Escape') {
          e.preventDefault();
          requestAbort();
          return;
        }
        // Tab quick-restart ONLY while RUNNING with answer input (or choice view) active
        if (e.key === 'Tab' && (target === inputRef.current || (is80 && config.choiceMode))) {
          e.preventDefault();
          requestRestart();
          return;
        }
        if (
          isDeliberate &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (e.key === 'h' || e.key === 'H')
        ) {
          e.preventDefault();
          setShowHint((prev) => {
            if (!prev) onMarkHintUsed();
            return !prev;
          });
          return;
        }
        if (is80 && config.choiceMode && ['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          const choice = sessionState.currentQuestion?.choices?.[idx];
          if (choice !== undefined) {
            e.preventDefault();
            onSubmit(choice);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isReady,
    sessionState.currentQuestion,
    isRunning,
    is80,
    isDeliberate,
    config.choiceMode,
    onStart,
    onReset,
    requestAbort,
    requestRestart,
    onSubmit,
    onMarkHintUsed,
  ]);

  const hintMethods = useMemo(() => {
    if (!showHint || !sessionState.currentQuestion) return [];
    const starred = starredMethods[sessionState.currentQuestion.primaryTag] ?? null;
    return getMethodsForQuestion(sessionState.currentQuestion, starred, 1);
  }, [showHint, sessionState.currentQuestion, starredMethods]);

  const selectMode = (mode: GameMode) => {
    setRangesOpen(false);
    const durationMs =
      mode === 'quant_80_in_8'
        ? 480_000
        : mode === 'adaptive_bandit' || mode === 'pattern_drill'
          ? config.drillStyle === 'deliberate'
            ? null
            : (config.durationMs ?? 120_000)
          : (config.durationMs ?? 120_000);
    const next: SessionConfig = {
      ...config,
      mode,
      durationMs,
      questionLimit: mode === 'quant_80_in_8' ? 80 : null,
      drillStyle: mode === 'adaptive_bandit' || mode === 'pattern_drill' ? config.drillStyle : 'timed',
      targetPattern: mode === 'pattern_drill' ? (config.targetPattern ?? 'mul:x8') : null,
    };
    onConfigChange(next);
  };

  const selectDuration = (sec: number) => {
    onSaveDuration(sec);
    onConfigChange({ ...config, durationMs: sec * 1000 });
  };

  const selectDrillStyle = (style: DrillStyle) => {
    onConfigChange({
      ...config,
      drillStyle: style,
      durationMs: style === 'deliberate' ? null : 120_000,
    });
  };

  if (isFinished && lastReport) {
    return (
      <SessionReport
        session={lastReport.session}
        attempts={lastReport.attempts}
        historicalAttempts={historicalAttempts}
        starredMethods={starredMethods}
        onToggleStar={onToggleStar}
        onPlayAgain={() => onStart()}
        onChangeMode={() => onReset()}
        onReplaySlowest={onReplaySlowest}
        onReplayNearMisses={onReplayNearMisses}
        onDrillPattern={onDrillPattern}
      />
    );
  }

  const activeCorrect = sessionState.attempts.filter((a) => a.correct).length;
  const activeWrong = sessionState.attempts.filter((a) => !a.correct && !a.timedOut).length;
  const activeScore = is80 ? activeCorrect - activeWrong : activeCorrect;
  const isAdaptiveGroup =
    config.mode === 'adaptive_bandit' ||
    config.mode === 'pattern_drill' ||
    config.mode === 'replay_slowest';

  return (
    <main className={`play-stage ${isRunning ? 'play-stage--running' : ''}`}>
      <div className={`play-config ${isRunning ? 'play-config--hidden' : ''}`} aria-hidden={isRunning}>
        <div className="pill-row" role="group" aria-label="Training mode">
          <button
            type="button"
            className={`pill ${config.mode === 'classic' ? 'pill--active' : ''}`}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              selectMode('classic');
            }}
            tabIndex={isRunning ? -1 : 0}
          >
            Classic
          </button>
          <button
            type="button"
            className={`pill ${config.mode === 'quant_sprint' ? 'pill--active' : ''}`}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              selectMode('quant_sprint');
            }}
            tabIndex={isRunning ? -1 : 0}
          >
            Quant Sprint
          </button>
          <button
            type="button"
            className={`pill ${config.mode === 'quant_80_in_8' ? 'pill--active' : ''}`}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              selectMode('quant_80_in_8');
            }}
            tabIndex={isRunning ? -1 : 0}
          >
            80-in-8
          </button>
          <button
            type="button"
            className={`pill ${isAdaptiveGroup ? 'pill--active' : ''}`}
            onClick={(e) => {
              if (e.detail > 0) e.currentTarget.blur();
              selectMode('adaptive_bandit');
            }}
            tabIndex={isRunning ? -1 : 0}
          >
            Adaptive
          </button>
        </div>

        <div className="pill-row" style={{ gap: '8px' }}>
          {(config.mode === 'classic' || config.mode === 'quant_sprint' || ((config.mode === 'adaptive_bandit' || config.mode === 'pattern_drill') && config.drillStyle === 'timed')) && (
            <>
              {DURATION_PRESETS.map((sec) => {
                const active = config.durationMs === sec * 1000;
                return (
                  <button
                    key={sec}
                    type="button"
                    className={`pill mono ${active ? 'pill--active' : ''}`}
                    onClick={(e) => {
                      if (e.detail > 0) e.currentTarget.blur();
                      selectDuration(sec);
                    }}
                    tabIndex={isRunning ? -1 : 0}
                  >
                    {sec}s
                  </button>
                );
              })}
            </>
          )}

          {config.mode === 'classic' && (
            <button
              type="button"
              className={`pill ${hasCustomBounds ? 'pill--warn' : ''}`}
              onClick={() => setRangesOpen((v) => !v)}
              aria-expanded={rangesOpen}
              tabIndex={isRunning ? -1 : 0}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              <span>{hasCustomBounds ? 'Custom ranges on' : 'Ranges'}</span>
              <ChevronIcon open={rangesOpen} />
            </button>
          )}

          {config.mode === 'quant_80_in_8' && (
            <>
              <span className="muted mono" style={{ fontSize: '0.8125rem' }}>
                80 questions, 8:00, +1 / −1
              </span>
              <button
                type="button"
                className={`pill ${config.choiceMode ? 'pill--active' : ''}`}
                onClick={() => {
                  onSaveChoiceMode(true);
                  onConfigChange({ ...config, choiceMode: true });
                }}
                tabIndex={isRunning ? -1 : 0}
              >
                4-choice (1–4)
              </button>
              <button
                type="button"
                className={`pill ${!config.choiceMode ? 'pill--active' : ''}`}
                onClick={() => {
                  onSaveChoiceMode(false);
                  onConfigChange({ ...config, choiceMode: false });
                }}
                tabIndex={isRunning ? -1 : 0}
              >
                Typed
              </button>
            </>
          )}

          {isAdaptiveGroup && (
            <>
              <button
                type="button"
                className={`pill ${config.mode === 'adaptive_bandit' ? 'pill--active' : ''}`}
                onClick={() => selectMode('adaptive_bandit')}
                tabIndex={isRunning ? -1 : 0}
              >
                Auto-bandit
              </button>
              <button
                type="button"
                className={`pill ${config.mode === 'pattern_drill' ? 'pill--active' : ''}`}
                onClick={() => selectMode('pattern_drill')}
                tabIndex={isRunning ? -1 : 0}
              >
                Pattern drill
              </button>
              {historicalAttempts.length >= 2 && (
                <button
                  type="button"
                  className={`pill ${config.mode === 'replay_slowest' ? 'pill--active' : ''}`}
                  onClick={onReplaySlowest}
                  tabIndex={isRunning ? -1 : 0}
                >
                  Replay slowest
                </button>
              )}
              {config.mode === 'adaptive_bandit' && (
                <select
                  className="select-clean"
                  aria-label="Bandit policy"
                  value={config.banditPolicy}
                  onChange={(e) => {
                    const next = e.target.value as BanditPolicy;
                    onSaveBanditPolicy(next);
                    onConfigChange({ ...config, banditPolicy: next });
                  }}
                  tabIndex={isRunning ? -1 : 0}
                >
                  <option value="ucb1">UCB1</option>
                  <option value="thompson">Thompson</option>
                </select>
              )}
              {config.mode === 'pattern_drill' && (
                <select
                  className="select-clean"
                  aria-label="Target pattern"
                  value={config.targetPattern ?? 'mul:x8'}
                  onChange={(e) =>
                    onConfigChange({ ...config, targetPattern: e.target.value as PatternTag })
                  }
                  tabIndex={isRunning ? -1 : 0}
                >
                  {DRILLABLE_PATTERNS.map((tag) => (
                    <option key={tag} value={tag}>
                      {PATTERN_LABELS[tag]}
                    </option>
                  ))}
                </select>
              )}
              {config.mode !== 'replay_slowest' && (
                <>
                  <button
                    type="button"
                    className={`pill ${config.drillStyle === 'timed' ? 'pill--active' : ''}`}
                    onClick={() => selectDrillStyle('timed')}
                    tabIndex={isRunning ? -1 : 0}
                  >
                    Timed
                  </button>
                  <button
                    type="button"
                    className={`pill ${config.drillStyle === 'deliberate' ? 'pill--active' : ''}`}
                    onClick={() => selectDrillStyle('deliberate')}
                    tabIndex={isRunning ? -1 : 0}
                  >
                    Deliberate
                  </button>
                </>
              )}
            </>
          )}
        </div>

        {config.mode === 'classic' && rangesOpen && !isRunning && (
          <CustomRangesPanel
            bounds={config.classicBounds}
            onChange={(next) => {
              onSaveBounds(next);
              onConfigChange({ ...config, classicBounds: next });
            }}
          />
        )}
      </div>

      <div className="play-center">
        {!isRunning ? (
          <div className="ready-box">
            <h1 className="ready-title">
              {isCoarsePointer ? 'Tap Start session to begin' : 'Press Space or Enter to start'}
            </h1>
            <p className="ready-sub">
              {config.mode === 'classic'
                ? 'Classic Zetamac bounds with zero-latency auto-advance. Question 1 appears when the clock starts.'
                : config.mode === 'quant_sprint'
                  ? 'Mixed 2×2 multiplication, percentages, squares, place value, decimals, fractions, and missing operands.'
                  : config.mode === 'quant_80_in_8'
                    ? config.choiceMode
                      ? '80 questions in 8 minutes. +1 correct, −1 wrong. Press 1–4 or tap an option to commit.'
                      : '80 questions in 8 minutes. +1 correct, −1 wrong. Press Enter to commit.'
                    : config.mode === 'pattern_drill'
                      ? `Focused drill on ${PATTERN_LABELS[config.targetPattern ?? 'mul:x8']}.`
                      : config.mode === 'replay_slowest'
                        ? 'Replaying your slowest recorded problems in order.'
                        : 'Adaptive drill draws from your costliest recent patterns while exploring under-sampled skills.'}
            </p>
            <div className="ready-features muted">
              Think/Type split {'\u00b7'} Factor heatmaps {'\u00b7'} Adaptive weakness drills {'\u00b7'}{' '}
              <span style={{ whiteSpace: 'nowrap' }}>80-in-8 sim</span>
            </div>
            {(config.mode === 'classic' || config.mode === 'quant_sprint' || config.mode === 'quant_80_in_8') && (
              <div className="ready-benchmark mono muted">
                {config.mode === 'classic'
                  ? 'Classic 120s: 60+ Interview Ready · 75+ Strong · 95+ Elite'
                  : config.mode === 'quant_80_in_8'
                    ? '80-in-8: 55+ Optiver pass · 65+ Competitive · 73+ Elite'
                    : 'Quant Sprint 120s: 28+ Interview Ready · 38+ Strong · 48+ Elite'}
              </div>
            )}
            {hasCustomBounds && (
              <div className="custom-ranges-notice" role="status">
                <span>
                  Custom ranges on — runs won&apos;t count toward Classic 120s readiness.
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn--ghost"
                  onClick={() => {
                    onSaveBounds(DEFAULT_CLASSIC_BOUNDS);
                    onConfigChange({ ...config, classicBounds: DEFAULT_CLASSIC_BOUNDS });
                  }}
                >
                  Reset to default
                </button>
              </div>
            )}
            <button
              ref={startBtnRef}
              type="button"
              className="btn btn--primary"
              onClick={() => onStart()}
            >
              Start session
            </button>
            <div className="play-hint-bar">
              <span className="play-hint-item">
                <span className="keycap">Space</span> start
              </span>
              <span className="play-hint-item">
                <span className="keycap">Tab</span> restart (in-run)
              </span>
              <span className="play-hint-item">
                <span className="keycap">Esc</span> exit
              </span>
            </div>
          </div>
        ) : (
          <>
            <div className="hud-strip" aria-live="off">
              <span className="hud-primary">
                {isDeliberate
                  ? formatClock(sessionState.elapsedMs)
                  : formatClock(sessionState.remainingMs ?? 0)}
              </span>
              {is80 && (
                <span>
                  {Math.min(80, sessionState.attempts.length + 1)}/80
                </span>
              )}
              {config.mode === 'replay_slowest' && config.questionLimit !== null && (
                <span>
                  {Math.min(config.questionLimit, sessionState.attempts.length + 1)}/{config.questionLimit}
                </span>
              )}
              <span
                className={
                  sessionState.lastFeedback === 'wrong'
                    ? 'bad-text'
                    : sessionState.lastFeedback === 'correct'
                      ? 'good-text'
                      : ''
                }
              >
                {is80 ? (activeScore >= 0 ? `+${activeScore}` : `${activeScore}`) : activeScore}
              </span>
              <div className="hud-mobile-actions">
                <button
                  type="button"
                  className={`btn btn-sm ${pendingConfirm === 'restart' ? 'btn--danger' : 'btn--ghost'}`}
                  tabIndex={-1}
                  onClick={requestRestart}
                >
                  {pendingConfirm === 'restart' ? 'Confirm' : 'Restart'}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${pendingConfirm === 'exit' ? 'btn--danger' : 'btn--ghost'}`}
                  tabIndex={-1}
                  onClick={requestAbort}
                >
                  {pendingConfirm === 'exit' ? 'Confirm' : 'Exit'}
                </button>
              </div>
            </div>

            {pendingConfirm && (
              <div className="exit-confirm-bar" role="status">
                <span>
                  {pendingConfirm === 'restart' ? (
                    <>
                      Restart and discard this run ({sessionState.attempts.length} answered)? Press{' '}
                      <span className="keycap">Tab</span> again to restart.
                    </>
                  ) : (
                    <>
                      Discard this run ({sessionState.attempts.length} answered)? Press{' '}
                      <span className="keycap">Esc</span> again to exit.
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn--ghost"
                  onClick={() => {
                    clearConfirmTimer();
                    setPendingConfirm(null);
                    if (!(is80 && config.choiceMode) && !suppressOsKeyboard) {
                      inputRef.current?.focus();
                    }
                  }}
                >
                  Keep going
                </button>
              </div>
            )}

            {currentQuestion && (() => {
              const needsFraction = !isTerminatingDecimal(currentQuestion.answer);
              const typingLongDecimal = needsFraction && /\.\d{4,}/.test(sessionState.input);
              return (
                <>
                  <div className="equation">{currentQuestion.display}</div>

                  {is80 && config.choiceMode && currentQuestion.choices ? (
                    <div className="choice-grid" role="group" aria-label="Answer choices">
                      {currentQuestion.choices.map((choice, idx) => (
                        <button
                          key={`${currentQuestion.id}-${choice}`}
                          type="button"
                          className="choice-btn"
                          onClick={(e) => {
                            if (e.detail > 0) e.currentTarget.blur();
                            onSubmit(choice);
                          }}
                        >
                          <span className="keycap">{idx + 1}</span>
                          <span>{choice.replace(/-/g, '\u2212')}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <>
                      <input
                        ref={inputRef}
                        type="text"
                        readOnly={suppressOsKeyboard}
                        inputMode={
                          suppressOsKeyboard
                            ? 'none'
                            : currentQuestion.integerOnly
                              ? 'numeric'
                              : currentQuestion.kind === 'fraction_op' || needsFraction
                                ? 'text'
                                : 'decimal'
                        }
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        aria-label="Answer"
                        className={`answer-input ${sessionState.lastFeedback === 'wrong' ? 'answer-input--wrong' : ''}`}
                        value={sessionState.input}
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' || e.key === 'Delete') {
                            keyKindRef.current = 'delete';
                          } else if (e.key === 'Enter' && is80) {
                            e.preventDefault();
                            onSubmit();
                          } else {
                            keyKindRef.current = 'insert';
                          }
                        }}
                        onChange={(e) => {
                          if (activeQIdRef.current !== currentQuestion.id) {
                            e.currentTarget.value = '';
                            return;
                          }
                          const normalized = e.target.value.replace(/\u2212/g, '-');
                          const allowed = currentQuestion.integerOnly
                            ? /[^0-9-]/g
                            : /[^0-9./-]/g;
                          const val = normalized.replace(allowed, '');
                          if (val === sessionState.input) {
                            e.currentTarget.value = sessionState.input;
                            keyKindRef.current = 'insert';
                            return;
                          }
                          const kind = val.length === 0 ? 'clear' : keyKindRef.current;
                          onKeystroke(val, kind);
                          keyKindRef.current = 'insert';
                        }}
                      />
                      {needsFraction && (
                        <div className={`format-hint ${typingLongDecimal ? 'warn-text' : 'muted'}`}>
                          Enter reduced fraction (e.g. a/b)
                        </div>
                      )}
                      {useMathKeypad && (
                        <MobileMathKeypad
                          value={sessionState.input}
                          showSubmit={is80}
                          onInsert={(ch) => onKeystroke(`${sessionState.input}${ch}`, 'insert')}
                          onBackspace={() => {
                            if (sessionState.input.length === 0) return;
                            onKeystroke(sessionState.input.slice(0, -1), 'delete');
                          }}
                          onClear={() => onKeystroke('', 'clear')}
                          onSubmit={() => onSubmit()}
                        />
                      )}
                    </>
                  )}

                {isDeliberate && (
                  <div className="deliberate-hint">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div className="toolbar-inline" style={{ gap: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn--ghost"
                          onClick={() => {
                            setShowHint((prev) => {
                              if (!prev) onMarkHintUsed();
                              return !prev;
                            });
                            if (!suppressOsKeyboard) {
                              inputRef.current?.focus();
                            }
                          }}
                        >
                          {showHint ? 'Hide method' : 'Show method (H)'}
                        </button>
                        {sessionState.attempts.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={onFinish}
                          >
                            End &amp; save
                          </button>
                        )}
                      </div>
                      <span className="muted" style={{ fontSize: '0.75rem' }}>
                        {PATTERN_LABELS[sessionState.currentQuestion.primaryTag]}
                      </span>
                    </div>
                    {showHint && hintMethods[0] && (() => {
                      const hintMethod = hintMethods[0];
                      const hintSteps =
                        hintMethod.steps.length > 1 ? hintMethod.steps.slice(0, -1) : [];
                      const finalLabel =
                        hintMethod.steps[hintMethod.steps.length - 1]?.label;
                      return (
                        <div className="method-card" style={{ marginTop: '10px' }}>
                          <div className="method-name" style={{ fontSize: '0.875rem' }}>
                            {hintMethod.name}
                          </div>
                          <p className="method-summary">{hintMethod.summary}</p>
                          <ol className="method-steps">
                            {hintSteps.map((s, idx) => (
                              <li key={idx} className="method-step">
                                <span className="method-step-label">{s.label}</span>
                                <span className="method-step-expr">{s.expression}</span>
                              </li>
                            ))}
                            <li className="method-step">
                              <span className="method-step-label">
                                {finalLabel ? `${finalLabel} (your turn)` : 'Final step'}
                              </span>
                              <span className="method-step-expr muted">
                                Finish the final step to solve
                              </span>
                            </li>
                          </ol>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </>
              );
            })()}
          </>
        )}
      </div>

      {isRunning && (
        <div className="focus-footer-hint">
          <button
            type="button"
            className={`focus-footer-btn ${pendingConfirm === 'restart' ? 'bad-text' : ''}`}
            tabIndex={-1}
            onClick={requestRestart}
          >
            <span className="keycap">Tab</span> {pendingConfirm === 'restart' ? 'confirm restart' : 'restart'}
          </button>
          <button
            type="button"
            className={`focus-footer-btn ${pendingConfirm === 'exit' ? 'bad-text' : ''}`}
            tabIndex={-1}
            onClick={requestAbort}
          >
            <span className="keycap">Esc</span> {pendingConfirm === 'exit' ? 'confirm exit' : 'exit'}
          </button>
        </div>
      )}
    </main>
  );
}
