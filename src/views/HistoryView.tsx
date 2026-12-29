import { useMemo, useRef, useState } from 'react';
import { getSessionElapsedMs } from '../engine/analytics';
import {
  CATEGORY_BENCHMARKS,
  evaluateSessionBenchmark,
  formatSpeed,
  type BenchmarkCategory,
} from '../engine/benchmarks';
import type { AttemptRecord, GameMode, PatternTag, PreferencesMap, SessionRecord } from '../engine/types';
import {
  buildAnkiTsv,
  buildBackupJson,
  buildSessionMarkdown,
  formatModeLabel,
  parseBackupJson,
  triggerFileDownload,
} from '../storage/exportImport';
import { DownloadIcon, TrashIcon, UploadIcon } from '../components/Icons';
import { SessionReport } from '../components/SessionReport';
import { Sparkline, type SparkPoint, type SparkReferenceLine } from '../components/Sparkline';

interface HistoryViewProps {
  sessions: readonly SessionRecord[];
  attempts: readonly AttemptRecord[];
  preferences: PreferencesMap;
  onDeleteSession: (id: string) => void;
  onImport: (
    payload: {
      sessions: readonly SessionRecord[];
      attempts: readonly AttemptRecord[];
      preferences?: Partial<PreferencesMap>;
    },
    mode: 'merge' | 'replace',
  ) => Promise<void>;
  onToggleStar: (patternKey: string, methodId: string) => void;
  onDrillPattern: (tag: PatternTag) => void;
  onReplayNearMisses?: (nearMissAttempts: readonly AttemptRecord[]) => void;
}

function sessionPaceQpm(s: SessionRecord): number {
  const durSec = Math.max(1, getSessionElapsedMs(s) / 1000);
  return Number(((s.correctCount / durSec) * 60).toFixed(1));
}

export function HistoryView({
  sessions,
  attempts,
  preferences,
  onDeleteSession,
  onImport,
  onToggleStar,
  onDrillPattern,
  onReplayNearMisses,
}: HistoryViewProps) {
  const [modeFilter, setModeFilter] = useState<'all' | GameMode>('all');
  const [series, setSeries] = useState<'primary' | 'speed'>('primary');
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(
    () => (modeFilter === 'all' ? sessions : sessions.filter((s) => s.config.mode === modeFilter)),
    [sessions, modeFilter],
  );

  const isMixedMode = modeFilter === 'all';
  const benchmarkCat: BenchmarkCategory | null =
    modeFilter === 'classic' || modeFilter === 'quant_sprint' || modeFilter === 'quant_80_in_8'
      ? modeFilter
      : null;

  const referenceLine: SparkReferenceLine | undefined = useMemo(() => {
    if (series !== 'primary' || benchmarkCat === null) return undefined;
    const bench = CATEGORY_BENCHMARKS[benchmarkCat];
    return { value: bench.targetLine, label: bench.targetLabel };
  }, [series, benchmarkCat]);

  const sparkPoints: SparkPoint[] = useMemo(() => {
    const chrono = [...filtered].reverse();
    const dayCounts = new Map<string, number>();
    for (const s of chrono) {
      const dayKey = new Date(s.startedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      dayCounts.set(dayKey, (dayCounts.get(dayKey) ?? 0) + 1);
    }
    return chrono.map((s) => {
      const d = new Date(s.startedAt);
      const dayKey = d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      const label =
        (dayCounts.get(dayKey) ?? 0) > 1
          ? `${dayKey} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })}`
          : dayKey;
      const pace = sessionPaceQpm(s);
      const speedSec = Number((s.medianTotalMs / 1000).toFixed(2));
      const val =
        series === 'speed' ? speedSec : isMixedMode ? pace : s.netScore;
      const detail =
        series === 'speed'
          ? `${formatModeLabel(s.config.mode)}: ${formatSpeed(s.medianTotalMs)} median`
          : isMixedMode
            ? `${formatModeLabel(s.config.mode)}: ${pace} q/min (${s.netScore} score)`
            : `${formatModeLabel(s.config.mode)}: ${s.netScore} score, ${formatSpeed(s.medianTotalMs)} median`;
      return { label, value: val, detail };
    });
  }, [filtered, series, isMixedMode]);

  if (viewingId) {
    const session = sessions.find((s) => s.id === viewingId);
    if (session) {
      const sAttempts = attempts
        .filter((a) => a.sessionId === session.id)
        .sort((a, b) => a.index - b.index);
      return (
        <SessionReport
          session={session}
          attempts={sAttempts}
          historicalAttempts={attempts}
          starredMethods={preferences.starredMethods}
          onToggleStar={onToggleStar}
          onReplayNearMisses={onReplayNearMisses}
          onDrillPattern={onDrillPattern}
          onBack={() => setViewingId(null)}
        />
      );
    }
  }

  const handleExportJson = () => {
    const json = buildBackupJson(sessions, attempts, preferences);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`zetalens-backup-${stamp}.json`, json, 'application/json');
    setNotice('Exported JSON backup.');
  };

  const handleImportFile = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = parseBackupJson(raw);
      await onImport(parsed, 'merge');
      setNotice(`Imported ${parsed.sessions.length} sessions and ${parsed.attempts.length} attempts.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleExportAnki = () => {
    const { tsv, cardCount } = buildAnkiTsv(attempts, preferences.starredMethods);
    if (cardCount === 0) {
      setNotice('No weak cards to export yet \u2014 only misses, stalls, wrong tries, and above-par solves are exported.');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`zetalens-anki-${stamp}.tsv`, tsv, 'text/tab-separated-values;charset=utf-8');
    setNotice(`Exported ${cardCount} weak Anki ${cardCount === 1 ? 'card' : 'cards'} (misses, stalls & slow solves) \u2014 File \u2192 Import in Anki.`);
  };

  return (
    <main className="page-shell">
      <div className="page-header">
        <h1 className="page-title">History</h1>
        <div className="toolbar-inline">
          {attempts.length > 0 && (
            <button type="button" className="btn btn--ghost" onClick={handleExportAnki}>
              <DownloadIcon />
              <span>Export Anki</span>
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={handleExportJson}>
            <DownloadIcon />
            <span>Export JSON</span>
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => fileRef.current?.click()}>
            <UploadIcon />
            <span>Import JSON</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {notice && (
        <div className="notice-bar" role="status">
          {notice}
        </div>
      )}

      <div className="toolbar-inline" style={{ justifyContent: 'space-between', marginBottom: '16px' }}>
        <div className="pill-row" role="group" aria-label="Mode filter">
          {([
            ['all', 'All'],
            ['classic', 'Classic'],
            ['quant_sprint', 'Quant Sprint'],
            ['quant_80_in_8', '80-in-8'],
            ['adaptive_bandit', 'Adaptive'],
            ['pattern_drill', 'Drill'],
            ['replay_slowest', 'Replay Slowest'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`pill ${modeFilter === id ? 'pill--active' : ''}`}
              onClick={() => setModeFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pill-row" role="group" aria-label="Chart metric">
          <button
            type="button"
            className={`pill ${series === 'primary' ? 'pill--active' : ''}`}
            onClick={() => setSeries('primary')}
          >
            {isMixedMode ? 'Pace (q/min)' : 'Score'}
          </button>
          <button
            type="button"
            className={`pill ${series === 'speed' ? 'pill--active' : ''}`}
            onClick={() => setSeries('speed')}
          >
            Speed (s/q)
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <p>No saved sessions yet. Complete a run on Play or import a JSON backup.</p>
        </div>
      ) : (
        <>
          <div className="chart-box" style={{ marginBottom: '28px' }}>
            <Sparkline
              points={sparkPoints}
              unit={series === 'speed' ? 's' : ''}
              decimals={series === 'speed' ? 1 : 0}
              height={164}
              colorVar={series === 'primary' ? 'var(--good-text)' : 'var(--ink)'}
              connectLine={!isMixedMode}
              referenceLine={referenceLine}
              hintText={
                isMixedMode
                  ? 'Select a single mode above for a trendline. Hover a dot for details.'
                  : 'Hover a point for exact values.'
              }
            />
          </div>

          <div className="table-scroll-hint muted" aria-hidden="true">
            Swipe table {'\u2192'}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Mode</th>
                  <th className="num">Duration</th>
                  <th className="num">Score</th>
                  <th className="num">Speed</th>
                  <th className="num">Think %</th>
                  <th className="num">Stalls</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const is80 = s.config.mode === 'quant_80_in_8';
                  const elapsedSec = Math.round(getSessionElapsedMs(s) / 1000);
                  const durLabel =
                    s.config.durationMs === null
                      ? `${elapsedSec}s (untimed)`
                      : `${elapsedSec}s`;
                  const splitSum = s.medianThinkMs + s.medianTypeMs;
                  const thinkPct =
                    s.correctCount > 0 && splitSum > 0
                      ? Math.round((s.medianThinkMs / splitSum) * 100)
                      : null;
                  const benchEval = evaluateSessionBenchmark(s);
                  const tierTone = benchEval
                    ? benchEval.tier.tone === 'good'
                      ? 'good-text'
                      : benchEval.tier.tone === 'warn'
                        ? 'warn-text'
                        : 'bad-text'
                    : '';
                  const isConfirmingDel = pendingDeleteId === s.id;
                  return (
                    <tr key={s.id}>
                      <td className="mono muted" style={{ fontSize: '0.8125rem' }}>
                        {new Date(s.startedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>{formatModeLabel(s.config.mode)}</td>
                      <td className="num muted">{durLabel}</td>
                      <td className="num">
                        <span>
                          {is80
                            ? `${s.netScore >= 0 ? `+${s.netScore}` : s.netScore} net`
                            : s.correctCount}
                        </span>
                        {benchEval && (
                          benchEval.isOfficial ? (
                            <span className={`history-tier ${tierTone}`}>
                              {benchEval.tier.label}
                            </span>
                          ) : (
                            <span className="history-tier muted">
                              {benchEval.isCustomBounds
                                ? 'custom bounds'
                                : benchEval.isExtrapolated && s.config.durationMs !== null
                                  ? `${Math.round(s.config.durationMs / 1000)}s \u2192 ${benchEval.score} proj.`
                                  : 'non-standard'}
                            </span>
                          )
                        )}
                      </td>
                      <td className="num" title={`${s.medianTotalMs}ms`}>
                        {formatSpeed(s.medianTotalMs)}
                      </td>
                      <td className="num muted">{thinkPct !== null ? `${thinkPct}%` : '\u2014'}</td>
                      <td className={`num ${s.stallCount > 0 ? 'warn-text' : 'muted'}`}>
                        {s.stallCount}
                      </td>
                      <td>
                        <div className="toolbar-inline" style={{ justifyContent: 'flex-end', gap: '8px' }}>
                          {isConfirmingDel ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn--danger"
                                onClick={() => {
                                  setPendingDeleteId(null);
                                  onDeleteSession(s.id);
                                }}
                              >
                                Delete?
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn--ghost"
                                onClick={() => setPendingDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setViewingId(s.id)}
                              >
                                View
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn--ghost"
                                onClick={() => {
                                  const sAttempts = attempts
                                    .filter((a) => a.sessionId === s.id)
                                    .sort((a, b) => a.index - b.index);
                                  triggerFileDownload(
                                    `zetalens-${s.config.mode}-${new Date(s.startedAt).toISOString().slice(0, 10)}.md`,
                                    buildSessionMarkdown(s, sAttempts),
                                    'text/markdown;charset=utf-8',
                                  );
                                }}
                              >
                                MD
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ marginLeft: '4px' }}
                                aria-label="Delete session"
                                title="Delete session"
                                onClick={() => setPendingDeleteId(s.id)}
                              >
                                <TrashIcon />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
