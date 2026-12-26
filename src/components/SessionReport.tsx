import { useMemo, useState } from 'react';
import type { AttemptRecord, PatternTag, SessionRecord } from '../engine/types';
import { buildSessionMarkdown, formatModeLabel, triggerFileDownload } from '../storage/exportImport';
import { DownloadIcon } from './Icons';
import { MethodsDrawer } from './MethodsDrawer';
import { QuestionTable } from './QuestionTable';
import { Sparkline, type SparkPoint } from './Sparkline';

interface SessionReportProps {
  session: SessionRecord;
  attempts: readonly AttemptRecord[];
  historicalAttempts: readonly AttemptRecord[];
  starredMethods: Record<string, string>;
  onToggleStar: (patternKey: string, methodId: string) => void;
  onPlayAgain?: () => void;
  onReplaySlowest?: () => void;
  onDrillPattern?: (tag: PatternTag) => void;
  onBack?: () => void;
}

export function SessionReport({
  session,
  attempts,
  historicalAttempts,
  starredMethods,
  onToggleStar,
  onPlayAgain,
  onReplaySlowest,
  onDrillPattern,
  onBack,
}: SessionReportProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdx = useMemo(
    () => (selectedId ? attempts.findIndex((a) => a.id === selectedId) : -1),
    [attempts, selectedId],
  );
  const selectedAttempt = selectedIdx >= 0 ? attempts[selectedIdx] ?? null : null;

  const is80 = session.config.mode === 'quant_80_in_8';
  const totalSplit = Math.max(1, session.medianThinkMs + session.medianTypeMs);
  const thinkPct = Math.round((session.medianThinkMs / totalSplit) * 100);
  const typePct = 100 - thinkPct;

  const sparkPoints: SparkPoint[] = useMemo(
    () =>
      session.fatigueSplits.map((b) => ({
        label: `${b.startSec}–${b.endSec}s`,
        value: b.solvesPerMin,
        detail: `${b.solvesPerMin}/min (${b.correctCount} solved, ${b.medianTotalMs}ms median, ${b.stallCount} stalls)`,
      })),
    [session.fatigueSplits],
  );

  const exportMd = () => {
    const md = buildSessionMarkdown(session, attempts);
    const stamp = new Date(session.startedAt).toISOString().slice(0, 10);
    triggerFileDownload(`zetalens-${session.config.mode}-${stamp}.md`, md, 'text/markdown;charset=utf-8');
  };

  const stepDrawer = (dir: -1 | 1) => {
    if (selectedIdx < 0 || attempts.length === 0) return;
    const nextIdx = (selectedIdx + dir + attempts.length) % attempts.length;
    const next = attempts[nextIdx];
    if (next) setSelectedId(next.id);
  };

  return (
    <main className="page-shell page-shell--report">
      <div className="page-header">
        <div>
          <h1 className="page-title">{formatModeLabel(session.config.mode)} report</h1>
          <div className="muted mono" style={{ fontSize: '0.75rem', marginTop: '4px' }}>
            {new Date(session.startedAt).toLocaleString()}
          </div>
        </div>
        <div className="toolbar-inline">
          {onBack && (
            <button type="button" className="btn btn--ghost" onClick={onBack}>
              Back to history
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={exportMd}>
            <DownloadIcon />
            <span>Export Markdown</span>
          </button>
          {onReplaySlowest && attempts.length >= 2 && (
            <button type="button" className="btn" onClick={onReplaySlowest}>
              Replay slowest
            </button>
          )}
          {onPlayAgain && (
            <button type="button" className="btn btn--primary" onClick={onPlayAgain}>
              Play again
            </button>
          )}
        </div>
      </div>

      <section className="summary-strip" aria-label="Session summary">
        <div className="summary-item">
          <span className="summary-label">{is80 ? 'Net score' : 'Score'}</span>
          <span className="summary-value">
            {is80 ? (session.netScore >= 0 ? `+${session.netScore}` : session.netScore) : session.correctCount}
          </span>
          <span className="summary-sub">
            {is80
              ? `${session.correctCount} right, ${session.wrongCount} wrong (${Math.round(session.accuracy * 100)}%)`
              : `${session.timeoutCount} timed out`}
          </span>
        </div>

        <div className="summary-item">
          <span className="summary-label">Median latency</span>
          <span className="summary-value">{session.medianTotalMs}ms</span>
          <span className="summary-sub">mean {session.meanTotalMs}ms</span>
        </div>

        <div className="summary-item">
          <span className="summary-label">Think vs type</span>
          <span className="summary-value">
            {thinkPct}% / {typePct}%
          </span>
          <span className="summary-sub">
            {session.medianThinkMs}ms / {session.medianTypeMs}ms
          </span>
          <div className="split-bar" aria-hidden="true">
            <div className="split-bar-think" style={{ width: `${thinkPct}%` }} />
            <div className="split-bar-type" style={{ width: `${typePct}%` }} />
          </div>
        </div>

        <div className="summary-item">
          <span className="summary-label">Stalls</span>
          <span className={`summary-value ${session.stallCount > 0 ? 'warn-text' : ''}`}>
            {session.stallCount}
          </span>
          <span className="summary-sub">
            {attempts.filter((a) => a.wrongAttempts.length > 0).length} corrected
          </span>
        </div>
      </section>

      <section className="section-block">
        <h2 className="section-heading">30s pace curve (solves per minute)</h2>
        <div className="chart-box">
          <Sparkline
            points={sparkPoints}
            height={136}
            emptyText="Complete a few problems to plot pace splits."
          />
        </div>
      </section>

      <section className="section-block">
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            marginBottom: '12px',
          }}
        >
          <h2 className="section-heading" style={{ margin: 0 }}>
            Question ledger
          </h2>
          <span className="muted" style={{ fontSize: '0.75rem' }}>
            Select any row to compare mental strategies
          </span>
        </div>
        <QuestionTable
          attempts={attempts}
          historicalAttempts={historicalAttempts}
          onSelectAttempt={(a) => setSelectedId(a.id)}
        />
      </section>

      <MethodsDrawer
        attempt={selectedAttempt}
        starredMethods={starredMethods}
        onToggleStar={onToggleStar}
        onClose={() => setSelectedId(null)}
        onStep={stepDrawer}
        onDrillPattern={onDrillPattern}
      />
    </main>
  );
}
