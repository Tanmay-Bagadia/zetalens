import { useMemo, useState } from 'react';
import {
  classifySessionHesitations,
  computePatternParMs,
} from '../engine/analytics';
import {
  formatDeltaSpeed,
  formatHesitationDetail,
  formatSpeed,
} from '../engine/benchmarks';
import { deserializeRational, formatDisplay } from '../engine/rational';
import type { AttemptRecord, HesitationInfo } from '../engine/types';

type SortKey = 'index' | 'totalMs' | 'thinkMs' | 'typeMs' | 'delta';
type LedgerFilter = 'all' | 'near_miss' | 'miss';

interface QuestionTableProps {
  attempts: readonly AttemptRecord[];
  historicalAttempts: readonly AttemptRecord[];
  hesitations?: ReadonlyMap<string, HesitationInfo>;
  onReplayNearMisses?: (nearMissAttempts: readonly AttemptRecord[]) => void;
  onSelectAttempt: (attempt: AttemptRecord) => void;
}

export function QuestionTable({
  attempts,
  historicalAttempts,
  hesitations: hesitationsProp,
  onReplayNearMisses,
  onSelectAttempt,
}: QuestionTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('index');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filter, setFilter] = useState<LedgerFilter>('all');

  const hesitations = useMemo(
    () => hesitationsProp ?? classifySessionHesitations(attempts, historicalAttempts),
    [hesitationsProp, attempts, historicalAttempts],
  );

  const nearMissAttempts = useMemo(
    () => attempts.filter((a) => hesitations.get(a.id)?.isHesitation),
    [attempts, hesitations],
  );

  const missCount = useMemo(
    () => attempts.filter((a) => !a.correct || a.timedOut).length,
    [attempts],
  );

  const rows = useMemo(() => {
    const existingIds = new Set(historicalAttempts.map((a) => a.id));
    const merged = [
      ...historicalAttempts,
      ...attempts.filter((a) => !existingIds.has(a.id)),
    ];
    const pool = merged.length > 0 ? merged : attempts;
    const parCache = new Map<string, number | null>();
    const filtered = attempts.filter((a) => {
      if (filter === 'near_miss') return Boolean(hesitations.get(a.id)?.isHesitation);
      if (filter === 'miss') return !a.correct || a.timedOut;
      return true;
    });
    const enriched = filtered.map((a) => {
      let par = parCache.get(a.primaryTag);
      if (par === undefined) {
        par = computePatternParMs(pool, a.primaryTag);
        parCache.set(a.primaryTag, par);
      }
      return {
        attempt: a,
        parMs: par,
        deltaMs: par !== null ? a.totalMs - par : null,
        hesitation: hesitations.get(a.id) ?? null,
      };
    });

    enriched.sort((x, y) => {
      let diff = 0;
      if (sortKey === 'index') diff = x.attempt.index - y.attempt.index;
      else if (sortKey === 'totalMs') diff = x.attempt.totalMs - y.attempt.totalMs;
      else if (sortKey === 'thinkMs') diff = x.attempt.thinkMs - y.attempt.thinkMs;
      else if (sortKey === 'typeMs') diff = x.attempt.typeMs - y.attempt.typeMs;
      else {
        if (x.deltaMs === null && y.deltaMs === null) diff = 0;
        else if (x.deltaMs === null) return 1;
        else if (y.deltaMs === null) return -1;
        else diff = x.deltaMs - y.deltaMs;
      }
      return sortDir === 'asc' ? diff : -diff;
    });
    return enriched;
  }, [attempts, historicalAttempts, hesitations, filter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'index' ? 'asc' : 'desc');
    }
  };

  const renderSort = (key: SortKey, label: string) => (
    <button
      type="button"
      className={`sort-btn ${sortKey === key ? 'sort-btn--active' : ''}`}
      onClick={() => toggleSort(key)}
    >
      <span>{label}</span>
      <span aria-hidden="true">{sortKey === key ? (sortDir === 'asc' ? '↑' : '↓') : ''}</span>
    </button>
  );

  return (
    <>
      <div className="ledger-toolbar">
        <div className="pill-row" role="tablist" aria-label="Filter questions">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`pill ${filter === 'all' ? 'pill--active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({attempts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'near_miss'}
            className={`pill ${filter === 'near_miss' ? 'pill--active' : ''}`}
            onClick={() => setFilter('near_miss')}
          >
            Near-misses ({nearMissAttempts.length})
          </button>
          {missCount > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'miss'}
              className={`pill ${filter === 'miss' ? 'pill--active' : ''}`}
              onClick={() => setFilter('miss')}
            >
              Misses ({missCount})
            </button>
          )}
        </div>
        {nearMissAttempts.length >= 1 && onReplayNearMisses && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onReplayNearMisses(nearMissAttempts)}
          >
            Replay near-misses
          </button>
        )}
      </div>

      <div className="table-scroll-hint muted" aria-hidden="true">
        Swipe table {'\u2192'}
      </div>
      <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>{renderSort('index', '#')}</th>
            <th>Expression</th>
            <th className="num">Answer</th>
            <th className="num">{renderSort('totalMs', 'Total')}</th>
            <th className="num">{renderSort('thinkMs', 'Think')}</th>
            <th
              className="num"
              title="First keystroke to final answer (includes edits/corrections)"
            >
              {renderSort('typeMs', 'Type / edit')}
            </th>
            <th
              className="num"
              title="Delta vs your personal 25th-percentile clean solve speed"
            >
              {renderSort('delta', 'vs Par')}
            </th>
            <th>Wrong tries</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: '20px 12px' }}>
                {filter === 'near_miss'
                  ? 'No near-misses flagged in this session.'
                  : filter === 'miss'
                    ? 'No misses in this session.'
                    : 'No questions recorded.'}
              </td>
            </tr>
          ) : (
            rows.map(({ attempt: a, deltaMs, hesitation }) => {
              const ans = formatDisplay(deserializeRational(a.answer), a.kind === 'fraction_op');
              const isNearMiss = Boolean(hesitation?.isHesitation);
              const detailTitle =
                hesitation && isNearMiss ? formatHesitationDetail(hesitation, a) ?? undefined : undefined;
              const status = a.timedOut
                ? { label: 'Timeout', color: 'var(--bad)', textClass: 'bad-text', reason: null }
                : !a.correct
                  ? { label: 'Wrong', color: 'var(--bad)', textClass: 'bad-text', reason: null }
                  : isNearMiss && hesitation
                    ? {
                        label: 'Near-miss',
                        color: 'var(--warn)',
                        textClass: 'warn-text',
                        reason: hesitation.label,
                      }
                    : a.stalled
                      ? { label: 'Stall', color: 'var(--warn)', textClass: 'warn-text', reason: null }
                      : deltaMs !== null && deltaMs <= 0
                        ? { label: 'Fast', color: 'var(--good)', textClass: 'good-text', reason: null }
                        : { label: 'OK', color: 'var(--ink-muted)', textClass: 'muted', reason: null };

              return (
                <tr
                  key={a.id}
                  className={`clickable${isNearMiss ? ' row--near-miss' : ''}`}
                  tabIndex={0}
                  onClick={() => onSelectAttempt(a)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectAttempt(a);
                    }
                  }}
                >
                  <td className="mono muted">{a.index + 1}</td>
                  <td className="mono">{a.display}</td>
                  <td className="num">{ans}</td>
                  <td className="num" title={`${a.totalMs}ms`}>{formatSpeed(a.totalMs)}</td>
                  <td className="num muted" title={`${a.thinkMs}ms`}>{formatSpeed(a.thinkMs)}</td>
                  <td className="num muted" title={`${a.typeMs}ms (first keystroke to answer, includes edits)`}>
                    {formatSpeed(a.typeMs)}
                  </td>
                  {deltaMs !== null ? (
                    <td
                      className={`num ${deltaMs <= 0 ? 'good-text' : deltaMs > 800 ? 'bad-text' : 'warn-text'}`}
                      title={`${deltaMs > 0 ? `+${deltaMs}` : `${deltaMs}`}ms vs personal par`}
                    >
                      {formatDeltaSpeed(deltaMs)}
                    </td>
                  ) : (
                    <td className="num muted" title="Calibrating — complete 5 clean solves">
                      {'\u2014'}
                    </td>
                  )}
                  <td className="mono bad-text" style={{ fontSize: '0.8125rem' }}>
                    {a.wrongAttempts.length > 0 ? a.wrongAttempts.join(', ') : <span className="muted">—</span>}
                  </td>
                  <td>
                    <span className={`status-chip ${status.textClass}`} title={detailTitle}>
                      <span className="status-dot" style={{ background: status.color }} />
                      <span>{status.label}</span>
                      {status.reason && (
                        <span className="hesitation-reason muted">{status.reason}</span>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      </div>
    </>
  );
}
