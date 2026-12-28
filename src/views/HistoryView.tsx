import { useMemo, useRef, useState } from 'react';
import {
  CATEGORY_BENCHMARKS,
  evaluateSessionBenchmark,
  formatSpeed,
  type BenchmarkCategory,
} from '../engine/benchmarks';
import type { AttemptRecord, GameMode, PatternTag, PreferencesMap, SessionRecord } from '../engine/types';
import {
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
  hasSampleData: boolean;
  onLoadSampleData: () => Promise<void>;
  onClearSampleData: () => Promise<void>;
  onToggleStar: (patternKey: string, methodId: string) => void;
  onDrillPattern: (tag: PatternTag) => void;
}

function sessionPaceQpm(s: SessionRecord): number {
  const durSec = Math.max(
    1,
    (s.config.durationMs ?? Math.max(30_000, s.endedAt - s.startedAt)) / 1000,
  );
  return Number(((s.correctCount / durSec) * 60).toFixed(1));
}

export function HistoryView({
  sessions,
  attempts,
  preferences,
  onDeleteSession,
  onImport,
  hasSampleData,
  onLoadSampleData,
  onClearSampleData,
  onToggleStar,
  onDrillPattern,
}: HistoryViewProps) {
  const [modeFilter, setModeFilter] = useState<'all' | GameMode>('all');
  const [series, setSeries] = useState<'primary' | 'speed'>('primary');
  const [viewingId, setViewingId] = useState<string | null>(null);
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
    return chrono.map((s) => {
      const label = new Date(s.startedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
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

  return (
    <main className="page-shell">
      <div className="page-header">
        <h1 className="page-title">History</h1>
        <div className="toolbar-inline">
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

      {hasSampleData && (
        <div className="sample-banner" role="status">
          <span>Showing sample sessions to preview analytics.</span>
          <button type="button" className="btn btn-sm" onClick={() => void onClearSampleData()}>
            Clear sample data
          </button>
        </div>
      )}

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
          <p>No saved sessions yet. Complete a run on Play, load sample data to preview trends, or import a JSON backup.</p>
          {sessions.length === 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => void onLoadSampleData()}
            >
              Load sample data
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="chart-box" style={{ marginBottom: '28px' }}>
            <Sparkline
              points={sparkPoints}
              unit={series === 'speed' ? 's' : isMixedMode ? '' : ''}
              decimals={series === 'speed' ? 1 : 0}
              height={164}
              colorVar={series === 'primary' ? 'var(--good-text)' : 'var(--ink)'}
              referenceLine={referenceLine}
            />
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
                  const durLabel =
                    s.config.durationMs === null
                      ? 'Untimed'
                      : `${Math.round(s.config.durationMs / 1000)}s`;
                  const denom = Math.max(1, s.medianThinkMs + s.medianTypeMs);
                  const thinkPct = Math.round((s.medianThinkMs / denom) * 100);
                  const benchEval = evaluateSessionBenchmark(s);
                  const tierTone = benchEval
                    ? benchEval.tier.tone === 'good'
                      ? 'good-text'
                      : benchEval.tier.tone === 'warn'
                        ? 'warn-text'
                        : 'bad-text'
                    : '';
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
                          <span className={`history-tier ${tierTone}`}>
                            {benchEval.tier.label}
                          </span>
                        )}
                      </td>
                      <td className="num" title={`${s.medianTotalMs}ms`}>
                        {formatSpeed(s.medianTotalMs)}
                      </td>
                      <td className="num muted">{thinkPct}%</td>
                      <td className={`num ${s.stallCount > 0 ? 'warn-text' : 'muted'}`}>
                        {s.stallCount}
                      </td>
                      <td>
                        <div className="toolbar-inline" style={{ justifyContent: 'flex-end', gap: '6px' }}>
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
                            aria-label="Delete session"
                            title="Delete session"
                            onClick={() => onDeleteSession(s.id)}
                          >
                            <TrashIcon />
                          </button>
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
