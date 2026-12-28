import { useMemo, useState } from 'react';
import { computePatternParMs } from '../engine/analytics';
import { formatDeltaSpeed, formatSpeed } from '../engine/benchmarks';
import { deserializeRational, formatDisplay } from '../engine/rational';
import type { AttemptRecord } from '../engine/types';

type SortKey = 'index' | 'totalMs' | 'thinkMs' | 'typeMs' | 'delta';

interface QuestionTableProps {
  attempts: readonly AttemptRecord[];
  historicalAttempts: readonly AttemptRecord[];
  onSelectAttempt: (attempt: AttemptRecord) => void;
}

export function QuestionTable({
  attempts,
  historicalAttempts,
  onSelectAttempt,
}: QuestionTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('index');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const rows = useMemo(() => {
    const existingIds = new Set(historicalAttempts.map((a) => a.id));
    const merged = [
      ...historicalAttempts,
      ...attempts.filter((a) => !existingIds.has(a.id)),
    ];
    const pool = merged.length > 0 ? merged : attempts;
    const parCache = new Map<string, number | null>();
    const enriched = attempts.map((a) => {
      let par = parCache.get(a.primaryTag);
      if (par === undefined) {
        par = computePatternParMs(pool, a.primaryTag);
        parCache.set(a.primaryTag, par);
      }
      return {
        attempt: a,
        parMs: par,
        deltaMs: par !== null ? a.totalMs - par : null,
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
  }, [attempts, historicalAttempts, sortKey, sortDir]);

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
          {rows.map(({ attempt: a, deltaMs }) => {
            const ans = formatDisplay(deserializeRational(a.answer), a.kind === 'fraction_op');
            const status = a.timedOut
              ? { label: 'Timeout', color: 'var(--bad)', textClass: 'bad-text' }
              : !a.correct
                ? { label: 'Wrong', color: 'var(--bad)', textClass: 'bad-text' }
                : a.stalled
                  ? { label: 'Stall', color: 'var(--warn)', textClass: 'warn-text' }
                  : deltaMs !== null && deltaMs <= 0
                    ? { label: 'Fast', color: 'var(--good)', textClass: 'good-text' }
                    : { label: 'OK', color: 'var(--ink-muted)', textClass: 'muted' };

            return (
              <tr
                key={a.id}
                className="clickable"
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
                  <span className={`status-chip ${status.textClass}`}>
                    <span className="status-dot" style={{ background: status.color }} />
                    {status.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}
