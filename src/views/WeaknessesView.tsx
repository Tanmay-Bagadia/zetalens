import { useMemo, useState } from 'react';
import {
  buildAdditionHeatmap,
  buildDivisionHeatmap,
  buildMultiplicationHeatmap,
  buildQuantHeatmap,
  buildSubtractionHeatmap,
} from '../engine/analytics';
import { buildPatternSummaries } from '../engine/bandit';
import type { AttemptRecord, BanditPolicy, GameMode, PatternTag, SessionRecord } from '../engine/types';
import { Heatmap } from '../components/Heatmap';

type HeatmapTab = 'mul' | 'div' | 'sub' | 'add' | 'quant';

interface WeaknessesViewProps {
  sessions: readonly SessionRecord[];
  attempts: readonly AttemptRecord[];
  banditPolicy: BanditPolicy;
  onChangePolicy: (policy: BanditPolicy) => void;
  onDrillPattern: (tag: PatternTag) => void;
  onStartAutoBandit: () => void;
}

export function WeaknessesView({
  sessions,
  attempts,
  banditPolicy,
  onChangePolicy,
  onDrillPattern,
  onStartAutoBandit,
}: WeaknessesViewProps) {
  const [modeScope, setModeScope] = useState<'all' | GameMode>('all');
  const [heatmapTab, setHeatmapTab] = useState<HeatmapTab>('mul');

  const scopedAttempts = useMemo(
    () => (modeScope === 'all' ? attempts : attempts.filter((a) => a.mode === modeScope)),
    [attempts, modeScope],
  );
  const scopedSessionCount = useMemo(
    () =>
      Math.max(
        1,
        modeScope === 'all'
          ? sessions.length
          : sessions.filter((s) => s.config.mode === modeScope).length,
      ),
    [sessions, modeScope],
  );

  const summaries = useMemo(
    () => buildPatternSummaries(scopedAttempts, banditPolicy, scopedSessionCount),
    [scopedAttempts, banditPolicy, scopedSessionCount],
  );

  const activeSummaries = useMemo(
    () => summaries.filter((s) => s.count > 0).slice(0, 14),
    [summaries],
  );

  const maxShare = Math.max(1, ...activeSummaries.map((s) => s.banditShare));

  const heatmap = useMemo(() => {
    if (heatmapTab === 'mul') return buildMultiplicationHeatmap(scopedAttempts);
    if (heatmapTab === 'div') return buildDivisionHeatmap(scopedAttempts);
    if (heatmapTab === 'sub') return buildSubtractionHeatmap(scopedAttempts);
    if (heatmapTab === 'add') return buildAdditionHeatmap(scopedAttempts);
    return buildQuantHeatmap(scopedAttempts);
  }, [heatmapTab, scopedAttempts]);

  return (
    <main className="page-shell">
      <div className="page-header">
        <h1 className="page-title">Weaknesses</h1>
        <div className="toolbar-inline">
          <select
            className="select-clean"
            aria-label="Filter by mode"
            value={modeScope}
            onChange={(e) => setModeScope(e.target.value as 'all' | GameMode)}
          >
            <option value="all">All modes</option>
            <option value="classic">Classic</option>
            <option value="quant_sprint">Quant Sprint</option>
            <option value="quant_80_in_8">80-in-8</option>
            <option value="adaptive_bandit">Adaptive Bandit</option>
            <option value="pattern_drill">Pattern Drill</option>
          </select>

          <div className="pill-row" role="group" aria-label="Bandit policy">
            <button
              type="button"
              className={`pill ${banditPolicy === 'ucb1' ? 'pill--active' : ''}`}
              onClick={() => onChangePolicy('ucb1')}
            >
              UCB1
            </button>
            <button
              type="button"
              className={`pill ${banditPolicy === 'thompson' ? 'pill--active' : ''}`}
              onClick={() => onChangePolicy('thompson')}
            >
              Thompson
            </button>
          </div>

          <button type="button" className="btn btn--primary" onClick={onStartAutoBandit}>
            Start auto-bandit
          </button>
        </div>
      </div>

      {scopedAttempts.length === 0 ? (
        <div className="empty-state">
          <p>No completed attempts match this filter yet. Finish a session on Play to populate weakness rankings and heatmaps.</p>
          <button type="button" className="btn btn--primary" onClick={onStartAutoBandit}>
            Start a drill
          </button>
        </div>
      ) : (
        <>
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
              <h2 className="section-heading" style={{ margin: 0 }}>
                Costliest patterns (seconds lost per 120s game)
              </h2>
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Sliding window of last 30 attempts per pattern
              </span>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Pattern</th>
                    <th className="num">Window</th>
                    <th className="num">Median</th>
                    <th className="num">Par</th>
                    <th className="num">Lost / 120s</th>
                    <th className="num">Mistake %</th>
                    <th>Bandit share</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSummaries.map((row) => (
                    <tr key={row.tag}>
                      <td>{row.label}</td>
                      <td className="num muted">{row.windowCount}/{row.count}</td>
                      <td className="num">{row.medianMs}ms</td>
                      <td className="num muted">{row.parMs}ms</td>
                      <td className={`num ${row.secondsLostPer120s >= 2 ? 'bad-text' : row.secondsLostPer120s > 0.5 ? 'warn-text' : 'good-text'}`}>
                        {row.secondsLostPer120s.toFixed(2)}s
                      </td>
                      <td className={`num ${row.mistakeRate >= 0.18 ? 'bad-text' : 'muted'}`}>
                        {Math.round(row.mistakeRate * 100)}%
                      </td>
                      <td>
                        <span className="share-bar-track" aria-hidden="true">
                          <span
                            className="share-bar-fill"
                            style={{
                              display: 'block',
                              width: `${Math.max(4, Math.round((row.banditShare / maxShare) * 100))}%`,
                            }}
                          />
                        </span>
                        <span className="mono" style={{ fontSize: '0.75rem' }}>
                          {row.banditShare.toFixed(1)}%
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onDrillPattern(row.tag)}
                        >
                          Drill
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="section-block">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <h2 className="section-heading" style={{ margin: 0 }}>
                Operation and factor heatmap
              </h2>
              <div className="pill-row" role="tablist" aria-label="Heatmap operation">
                {([
                  ['mul', 'Multiplication'],
                  ['div', 'Division'],
                  ['sub', 'Subtraction'],
                  ['add', 'Addition'],
                  ['quant', 'Quant'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={heatmapTab === id}
                    className={`pill ${heatmapTab === id ? 'pill--active' : ''}`}
                    onClick={() => setHeatmapTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <Heatmap heatmap={heatmap} onSelectPattern={onDrillPattern} />
            <div className="muted" style={{ fontSize: '0.75rem', marginTop: '8px' }}>
              Green cells are faster than par; terracotta intensifies as median latency exceeds par or mistakes rise. Click any cell to drill.
            </div>
          </section>
        </>
      )}
    </main>
  );
}
