import { useCallback, useEffect, useMemo, useState } from 'react';
import { TopBar, type ViewId } from './components/TopBar';
import { getSessionElapsedMs } from './engine/analytics';
import type { BenchmarkCategory } from './engine/benchmarks';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type PatternTag,
  type Question,
  type SessionConfig,
} from './engine/types';
import {
  buildNearMissReplayQuestions,
  buildSlowestReplayQuestions,
  useSessionController,
} from './hooks/useSessionController';
import { useStore } from './hooks/useStore';
import { useTheme } from './hooks/useTheme';
import { HistoryView } from './views/HistoryView';
import { PlayView } from './views/PlayView';
import { WeaknessesView } from './views/WeaknessesView';

export function App() {
  const [view, setView] = useState<ViewId>('play');
  const store = useStore();
  const { theme, setTheme, toggleTheme } = useTheme('light');

  const [config, setConfig] = useState<SessionConfig>({
    mode: 'classic',
    durationMs: 120_000,
    questionLimit: null,
    drillStyle: 'timed',
    targetPattern: null,
    banditPolicy: 'ucb1',
    choiceMode: true,
    classicBounds: DEFAULT_CLASSIC_BOUNDS,
  });

  const [replayQuestions, setReplayQuestions] = useState<Question[]>([]);
  const [prefsHydrated, setPrefsHydrated] = useState(false);

  // Sync persisted preferences once IndexedDB opens
  useEffect(() => {
    if (!store.ready || prefsHydrated) return;
    setPrefsHydrated(true);
    setTheme(store.preferences.theme);
    setConfig((prev) => ({
      ...prev,
      durationMs: store.preferences.durationSec * 1000,
      banditPolicy: store.preferences.banditPolicy,
      choiceMode: store.preferences.choiceMode80,
      classicBounds: store.preferences.classicBounds,
    }));
  }, [store.ready, store.preferences, prefsHydrated, setTheme]);

  const totalDurationMs = useMemo(
    () => store.sessions.reduce((acc, s) => acc + getSessionElapsedMs(s), 0),
    [store.sessions],
  );

  const controller = useSessionController({
    config,
    allAttempts: store.attempts,
    sessionCount: store.sessions.length,
    totalDurationMs,
    opMedians: store.opMedians,
    globalMedian: store.globalMedian,
    replayQuestions,
    onComplete: store.persistSession,
  });

  const handleConfigChange = useCallback(
    (next: SessionConfig) => {
      setConfig(next);
      controller.syncConfig(next);
    },
    [controller],
  );

  const handleSelectView = useCallback(
    (nextView: ViewId) => {
      if (controller.state.status === 'RUNNING') {
        controller.reset();
      } else if (nextView === 'play' && controller.state.status === 'FINISHED') {
        controller.reset();
      }
      setView(nextView);
    },
    [controller],
  );

  const handleDrillPattern = useCallback(
    (tag: PatternTag) => {
      const next: SessionConfig = {
        ...config,
        mode: 'pattern_drill',
        targetPattern: tag,
        questionLimit: null,
        durationMs: config.drillStyle === 'deliberate' ? null : (config.durationMs ?? 120_000),
      };
      setConfig(next);
      controller.syncConfig(next);
      setView('play');
    },
    [config, controller],
  );

  const handleStartAutoBandit = useCallback(() => {
    const next: SessionConfig = {
      ...config,
      mode: 'adaptive_bandit',
      targetPattern: null,
      questionLimit: null,
      durationMs: config.drillStyle === 'deliberate' ? null : 120_000,
    };
    setConfig(next);
    controller.syncConfig(next);
    setView('play');
  }, [config, controller]);

  const handleQuickPractice = useCallback(
    (mode: BenchmarkCategory) => {
      const next: SessionConfig = {
        ...config,
        mode,
        targetPattern: null,
        questionLimit: mode === 'quant_80_in_8' ? 80 : null,
        durationMs: mode === 'quant_80_in_8' ? 480_000 : 120_000,
        drillStyle: 'timed',
        ...(mode === 'classic' ? { classicBounds: DEFAULT_CLASSIC_BOUNDS } : {}),
      };
      setConfig(next);
      controller.syncConfig(next);
      setView('play');
    },
    [config, controller],
  );

  const handleReplaySlowest = useCallback(() => {
    const source =
      controller.lastReport && controller.lastReport.attempts.length >= 2
        ? controller.lastReport.attempts
        : store.attempts;
    const list = buildSlowestReplayQuestions(source, 20);
    if (list.length === 0) return;
    setReplayQuestions(list);
    const next: SessionConfig = {
      ...config,
      mode: 'replay_slowest',
      durationMs: 120_000,
      questionLimit: list.length,
      drillStyle: 'timed',
      targetPattern: null,
    };
    setConfig(next);
    controller.syncConfig(next);
    setView('play');
  }, [config, controller, store.attempts]);

  const handleReplayNearMisses = useCallback(
    (nearMissAttempts: readonly AttemptRecord[]) => {
      const list = buildNearMissReplayQuestions(nearMissAttempts, 20);
      if (list.length === 0) return;
      setReplayQuestions(list);
      const next: SessionConfig = {
        ...config,
        mode: 'replay_slowest',
        durationMs: 120_000,
        questionLimit: list.length,
        drillStyle: 'timed',
        targetPattern: null,
      };
      setConfig(next);
      controller.syncConfig(next);
      setView('play');
    },
    [config, controller],
  );

  const focusMode = view === 'play' && controller.state.status === 'RUNNING';

  // Alt+1/2/3 view switching never collides with typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === '1') {
        e.preventDefault();
        handleSelectView('play');
      } else if (e.key === '2') {
        e.preventDefault();
        handleSelectView('weaknesses');
      } else if (e.key === '3') {
        e.preventDefault();
        handleSelectView('history');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectView]);

  return (
    <>
      <TopBar
        activeView={view}
        onSelectView={handleSelectView}
        theme={theme}
        onToggleTheme={toggleTheme}
        focusMode={focusMode}
      />

      {store.error && (
        <div className="page-shell" style={{ paddingBottom: 0 }}>
          <div className="notice-bar bad-text" role="alert">
            {store.error}
          </div>
        </div>
      )}

      {view === 'play' && (
        <PlayView
          config={config}
          onConfigChange={handleConfigChange}
          sessionState={controller.state}
          lastReport={controller.lastReport}
          historicalAttempts={store.attempts}
          starredMethods={store.preferences.starredMethods}
          onToggleStar={(k, m) => void store.toggleStarredMethod(k, m)}
          onStart={(override) => controller.start(override)}
          onReset={(override) => controller.reset(override)}
          onKeystroke={controller.onKeystroke}
          onSubmit={controller.onSubmit}
          onFinish={controller.finish}
          onAbort={controller.abort}
          onMarkHintUsed={controller.markHintUsed}
          onReplaySlowest={handleReplaySlowest}
          onReplayNearMisses={handleReplayNearMisses}
          onDrillPattern={handleDrillPattern}
          onSaveBounds={(b) => void store.updatePref('classicBounds', b)}
          onSaveDuration={(sec) => void store.updatePref('durationSec', sec)}
          onSaveChoiceMode={(c) => void store.updatePref('choiceMode80', c)}
          onSaveBanditPolicy={(p) => void store.updatePref('banditPolicy', p)}
        />
      )}

      {view === 'weaknesses' && (
        <WeaknessesView
          sessions={store.sessions}
          attempts={store.attempts}
          starredMethods={store.preferences.starredMethods}
          banditPolicy={config.banditPolicy}
          onChangePolicy={(p) => {
            setConfig((prev) => ({ ...prev, banditPolicy: p }));
            void store.updatePref('banditPolicy', p);
          }}
          onDrillPattern={handleDrillPattern}
          onStartAutoBandit={handleStartAutoBandit}
          onQuickPractice={handleQuickPractice}
        />
      )}

      {view === 'history' && (
        <HistoryView
          sessions={store.sessions}
          attempts={store.attempts}
          preferences={store.preferences}
          onDeleteSession={(id) => void store.removeSession(id)}
          onImport={store.importData}
          onToggleStar={(k, m) => void store.toggleStarredMethod(k, m)}
          onDrillPattern={handleDrillPattern}
          onReplayNearMisses={handleReplayNearMisses}
        />
      )}
    </>
  );
}
