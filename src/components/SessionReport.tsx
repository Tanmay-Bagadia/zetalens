import { useMemo, useState } from 'react';
import {
  classifySessionHesitations,
  countHesitationBreakdown,
} from '../engine/analytics';
import {
  CATEGORY_BENCHMARKS,
  buildSessionDiagnosis,
  evaluateSessionBenchmark,
  formatSpeed,
} from '../engine/benchmarks';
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
  onChangeMode?: () => void;
  onReplaySlowest?: () => void;
  onReplayNearMisses?: (nearMissAttempts: readonly AttemptRecord[]) => void;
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
  onChangeMode,
  onReplaySlowest,
  onReplayNearMisses,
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
  const rawSplitSum = session.medianThinkMs + session.medianTypeMs;
  const hasSplit = session.correctCount > 0 && rawSplitSum > 0;
  const thinkPct = hasSplit ? Math.round((session.medianThinkMs / rawSplitSum) * 100) : 0;
  const typePct = hasSplit ? 100 - thinkPct : 0;

  const hesitations = useMemo(
    () => classifySessionHesitations(attempts, historicalAttempts),
    [attempts, historicalAttempts],
  );
  const hesitationBreakdown = useMemo(
    () => countHesitationBreakdown(attempts, hesitations),
    [attempts, hesitations],
  );
  const nearMissSub = useMemo(() => {
    if (hesitationBreakdown.total === 0) {
      return session.correctCount > 0 ? 'Clean solves' : '\u2014';
    }
    const parts: string[] = [];
    if (hesitationBreakdown.pauseCount > 0) {
      parts.push(
        `${hesitationBreakdown.pauseCount} ${hesitationBreakdown.pauseCount === 1 ? 'pause' : 'pauses'}`,
      );
    }
    if (hesitationBreakdown.editCount > 0) {
      parts.push(
        `${hesitationBreakdown.editCount} ${hesitationBreakdown.editCount === 1 ? 'edit' : 'edits'}`,
      );
    }
    return parts.join(' \u00b7 ');
  }, [hesitationBreakdown, session.correctCount]);

  const benchmark = useMemo(() => evaluateSessionBenchmark(session), [session]);
  const benchmarkDef = benchmark ? CATEGORY_BENCHMARKS[benchmark.category] : null;
  const diagnosis = useMemo(
    () => buildSessionDiagnosis(session, attempts, historicalAttempts),
    [session, attempts, historicalAttempts],
  );

  const sparkPoints: SparkPoint[] = useMemo(
    () =>
      session.fatigueSplits.map((b) => ({
        label: `${b.startSec}–${b.endSec}s`,
        value: b.solvesPerMin,
        detail: `${b.solvesPerMin}/min (${b.correctCount} solved, ${formatSpeed(b.medianTotalMs)} median, ${b.stallCount} stalls)`,
      })),
    [session.fatigueSplits],
  );

  const exportMd = () => {
    const md = buildSessionMarkdown(session, attempts, historicalAttempts);
    const stamp = new Date(session.startedAt).toISOString().slice(0, 10);
    triggerFileDownload(`zetalens-${session.config.mode}-${stamp}.md`, md, 'text/markdown;charset=utf-8');
  };

  const stepDrawer = (dir: -1 | 1) => {
    if (selectedIdx < 0 || attempts.length === 0) return;
    const nextIdx = (selectedIdx + dir + attempts.length) % attempts.length;
    const next = attempts[nextIdx];
    if (next) setSelectedId(next.id);
  };

  const tierTextClass = benchmark
    ? benchmark.tier.tone === 'good'
      ? 'good-text'
      : benchmark.tier.tone === 'warn'
        ? 'warn-text'
        : 'bad-text'
    : '';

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
          {onChangeMode && (
            <button
              type="button"
              className="btn"
              onClick={onChangeMode}
              title="Back to mode and duration setup"
            >
              Change mode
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
          <span className="summary-label">Median speed</span>
          <span className="summary-value" title={`${session.medianTotalMs}ms`}>
            {formatSpeed(session.medianTotalMs)}
          </span>
          <span className="summary-sub" title={`${session.meanTotalMs}ms`}>
            mean {formatSpeed(session.meanTotalMs)}
          </span>
        </div>

        <div className="summary-item">
          <span className="summary-label">Think vs type/edit</span>
          <span className="summary-value">
            {hasSplit ? `${thinkPct}% / ${typePct}%` : '\u2014'}
          </span>
          <span className="summary-sub">
            {hasSplit
              ? `${formatSpeed(session.medianThinkMs)} / ${formatSpeed(session.medianTypeMs)}`
              : 'No solved questions'}
          </span>
          {hasSplit && (
            <div className="split-bar" aria-hidden="true">
              <div className="split-bar-think" style={{ width: `${thinkPct}%` }} />
              <div className="split-bar-type" style={{ width: `${typePct}%` }} />
            </div>
          )}
        </div>

        <div className="summary-item">
          <span
            className="summary-label"
            title="Correct solves where you paused, stalled, backspaced, or retried"
          >
            Near-misses
          </span>
          <span className={`summary-value ${hesitationBreakdown.total > 0 ? 'warn-text' : ''}`}>
            {hesitationBreakdown.total}
          </span>
          <span className="summary-sub">
            {nearMissSub}
          </span>
        </div>
      </section>

      {benchmark && benchmarkDef && (
        <section className="benchmark-strip" aria-label="Interview benchmark">
          <div className="benchmark-strip-head">
            <div className="toolbar-inline" style={{ gap: '10px' }}>
              <span className={`tier-label-chip ${tierTextClass}`}>
                <span
                  className="status-dot"
                  style={{
                    background:
                      benchmark.tier.tone === 'good'
                        ? 'var(--good)'
                        : benchmark.tier.tone === 'warn'
                          ? 'var(--warn)'
                          : 'var(--bad)',
                  }}
                />
                {benchmark.tier.label}
              </span>
              <span className="mono" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                {benchmark.score} {benchmarkDef.unit}
              </span>
              {benchmark.isExtrapolated && session.config.durationMs !== null && (
                <span className="muted" style={{ fontSize: '0.75rem' }}>
                  (projected to 120s from {Math.round(session.config.durationMs / 1000)}s)
                </span>
              )}
              {benchmark.isCustomBounds && (
                <span className="muted" style={{ fontSize: '0.75rem' }}>
                  (custom ranges)
                </span>
              )}
              {!benchmark.isOfficial && (
                <span className="muted" style={{ fontSize: '0.75rem' }}>
                  {'\u00b7'} Not counted toward Analytics readiness (requires standard 120s default bounds)
                </span>
              )}
            </div>
            <span className="muted" style={{ fontSize: '0.8125rem' }}>
              {benchmark.nextTier
                ? `+${benchmark.pointsToNext} ${benchmarkDef.unit} to ${benchmark.nextTier.label} (${benchmark.nextTier.minScore}+)`
                : 'Top-tier interview pace'}
            </span>
          </div>

          <div className="tier-bar-wrap" aria-hidden="true">
            <div className="tier-bar">
              <div className="tier-bar-fill" style={{ width: `${benchmark.progressPct}%` }} />
              {benchmarkDef.ticks.map((tick) => {
                const leftPct = Math.max(
                  0,
                  Math.min(100, ((tick - benchmarkDef.scaleMin) / (benchmarkDef.scaleMax - benchmarkDef.scaleMin)) * 100),
                );
                return (
                  <span
                    key={tick}
                    className="tier-tick"
                    style={{ left: `${leftPct}%` }}
                  />
                );
              })}
              <span
                className="tier-marker"
                style={{
                  left: `${benchmark.progressPct}%`,
                  background:
                    benchmark.tier.tone === 'good'
                      ? 'var(--good)'
                      : benchmark.tier.tone === 'warn'
                        ? 'var(--warn)'
                        : 'var(--bad)',
                }}
              />
            </div>
            <div className="tier-tick-labels mono muted">
              {benchmarkDef.ticks.map((tick) => {
                const leftPct = Math.max(
                  0,
                  Math.min(100, ((tick - benchmarkDef.scaleMin) / (benchmarkDef.scaleMax - benchmarkDef.scaleMin)) * 100),
                );
                return (
                  <span
                    key={tick}
                    style={{ left: `${leftPct}%` }}
                  >
                    {tick}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="muted" style={{ fontSize: '0.75rem' }}>
            {benchmark.tier.note}
          </div>
        </section>
      )}

      <section className="diagnosis-bar" aria-label="Session takeaway">
        <p className="diagnosis-text">{diagnosis.summary}</p>
        {onDrillPattern && diagnosis.weakestTag && diagnosis.weakestLabel && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onDrillPattern(diagnosis.weakestTag!)}
          >
            Drill {diagnosis.weakestLabel}
          </button>
        )}
      </section>

      {session.fatigueSplits.length >= 2 && (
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
      )}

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
          hesitations={hesitations}
          onReplayNearMisses={onReplayNearMisses}
          onSelectAttempt={(a) => setSelectedId(a.id)}
        />
      </section>

      <MethodsDrawer
        attempt={selectedAttempt}
        hesitation={selectedAttempt ? hesitations.get(selectedAttempt.id) ?? null : null}
        starredMethods={starredMethods}
        onToggleStar={onToggleStar}
        onClose={() => setSelectedId(null)}
        onStep={stepDrawer}
        onDrillPattern={onDrillPattern}
      />
    </main>
  );
}
