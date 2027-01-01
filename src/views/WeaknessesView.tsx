import { useMemo, useState } from 'react';
import {
  buildAdditionHeatmap,
  buildDivisionHeatmap,
  buildMultiplicationHeatmap,
  buildQuantHeatmap,
  buildSubtractionHeatmap,
  getSessionElapsedMs,
} from '../engine/analytics';
import { buildPatternSummaries } from '../engine/bandit';
import {
  CATEGORY_BENCHMARKS,
  COMPANY_BENCHMARKS,
  computeReadinessOverview,
  evaluateCompanyStatus,
  findTierForScore,
  formatSpeed,
  type BenchmarkCategory,
  type CompanyStatus,
} from '../engine/benchmarks';
import {
  CLASSIC_PRIMARY_PATTERNS,
  DEFAULT_BANDIT_ARMS,
  QUANT_DRILL_PATTERNS,
} from '../engine/classifier';
import { MIN_SAMPLES_FOR_STATS } from '../engine/config';
import type { AttemptRecord, BanditPolicy, GameMode, PatternTag, SessionRecord } from '../engine/types';
import { Heatmap } from '../components/Heatmap';
import { ChevronIcon, DownloadIcon } from '../components/Icons';
import { buildAnkiTsv, triggerFileDownload } from '../storage/exportImport';

type AnalyticsTab = 'overview' | 'benchmarks' | 'heatmaps';
type HeatmapTab = 'mul' | 'div' | 'sub' | 'add' | 'quant';

interface WeaknessesViewProps {
  sessions: readonly SessionRecord[];
  attempts: readonly AttemptRecord[];
  starredMethods: Record<string, string>;
  banditPolicy: BanditPolicy;
  onChangePolicy: (policy: BanditPolicy) => void;
  onDrillPattern: (tag: PatternTag) => void;
  onStartAutoBandit: () => void;
  onQuickPractice?: (mode: BenchmarkCategory) => void;
}

function statusDisplay(status: CompanyStatus): { label: string; dot: string; textClass: string } {
  switch (status) {
    case 'meets':
      return { label: 'On pace', dot: 'var(--good)', textClass: 'good-text' };
    case 'close':
      return { label: 'Close', dot: 'var(--warn)', textClass: 'warn-text' };
    case 'building':
      return { label: 'Building', dot: 'var(--bad)', textClass: 'bad-text' };
    case 'untested':
      return { label: 'No std run', dot: 'var(--ink-muted)', textClass: 'muted' };
  }
}

export function WeaknessesView({
  sessions,
  attempts,
  starredMethods,
  banditPolicy,
  onChangePolicy,
  onDrillPattern,
  onStartAutoBandit,
  onQuickPractice,
}: WeaknessesViewProps) {
  const [tab, setTab] = useState<AnalyticsTab>('overview');
  const [modeScope, setModeScope] = useState<'all' | GameMode>('all');
  const [heatmapTab, setHeatmapTab] = useState<HeatmapTab>('mul');
  const [benchCat, setBenchCat] = useState<BenchmarkCategory>('classic');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const scopedSessions = useMemo(
    () => (modeScope === 'all' ? sessions : sessions.filter((s) => s.config.mode === modeScope)),
    [sessions, modeScope],
  );
  const scopedAttempts = useMemo(
    () => (modeScope === 'all' ? attempts : attempts.filter((a) => a.mode === modeScope)),
    [attempts, modeScope],
  );
  const scopedDurationMs = useMemo(
    () => scopedSessions.reduce((acc, s) => acc + getSessionElapsedMs(s), 0),
    [scopedSessions],
  );
  const scopedArms = useMemo(
    () =>
      modeScope === 'classic'
        ? CLASSIC_PRIMARY_PATTERNS
        : modeScope === 'quant_sprint'
          ? QUANT_DRILL_PATTERNS
          : DEFAULT_BANDIT_ARMS,
    [modeScope],
  );

  const summaries = useMemo(
    () =>
      buildPatternSummaries(
        scopedAttempts,
        banditPolicy,
        Math.max(1, scopedSessions.length),
        scopedArms,
        scopedDurationMs > 0 ? scopedDurationMs : undefined,
        Date.now(),
      ),
    [scopedAttempts, banditPolicy, scopedSessions.length, scopedArms, scopedDurationMs],
  );

  const handleExportAnki = () => {
    const { tsv, cardCount } = buildAnkiTsv(scopedAttempts, starredMethods);
    if (cardCount === 0) {
      setNotice('No weak cards to export yet \u2014 only misses, near-misses, stalls, and above-par solves are exported.');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`zetalens-anki-${stamp}.tsv`, tsv, 'text/tab-separated-values;charset=utf-8');
    setNotice(`Exported ${cardCount} weak Anki ${cardCount === 1 ? 'card' : 'cards'} (misses, near-misses & slow solves) \u2014 File \u2192 Import in Anki.`);
  };

  const dueSummaries = useMemo(
    () =>
      summaries
        .filter((s) => s.count > 0 && s.retentionDue)
        .sort((a, b) => (a.retrievability ?? 1) - (b.retrievability ?? 1)),
    [summaries],
  );

  const practicedSummaries = useMemo(
    () => summaries.filter((s) => s.count > 0),
    [summaries],
  );

  const activeSummaries = useMemo(() => {
    const top = practicedSummaries.slice(0, 12);
    const topTags = new Set(top.map((s) => s.tag));
    const extraDue = dueSummaries.filter((s) => !topTags.has(s.tag));
    return [...top, ...extraDue];
  }, [practicedSummaries, dueSummaries]);

  const maxShare = Math.max(1, ...activeSummaries.map((s) => s.banditShare));

  const readiness = useMemo(
    () => computeReadinessOverview(sessions, attempts, practicedSummaries),
    [sessions, attempts, practicedSummaries],
  );

  const heatmap = useMemo(() => {
    if (heatmapTab === 'mul') return buildMultiplicationHeatmap(scopedAttempts);
    if (heatmapTab === 'div') return buildDivisionHeatmap(scopedAttempts);
    if (heatmapTab === 'sub') return buildSubtractionHeatmap(scopedAttempts);
    if (heatmapTab === 'add') return buildAdditionHeatmap(scopedAttempts);
    return buildQuantHeatmap(scopedAttempts);
  }, [heatmapTab, scopedAttempts]);

  const activeBench = CATEGORY_BENCHMARKS[benchCat];
  const userBestForCat = readiness.bestByCategory[benchCat] ?? null;
  const userBestTierId =
    userBestForCat !== null ? findTierForScore(benchCat, userBestForCat).tier.id : null;

  return (
    <main className="page-shell">
      <div className="page-header">
        <h1 className="page-title">Analytics</h1>
        <div className="toolbar-inline">
          {tab !== 'benchmarks' && (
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
              <option value="adaptive_bandit">Adaptive Drill</option>
              <option value="pattern_drill">Pattern Drill</option>
              <option value="replay_slowest">Replay Slowest</option>
            </select>
          )}
          <button type="button" className="btn btn--primary" onClick={onStartAutoBandit}>
            Start adaptive drill
          </button>
        </div>
      </div>

      <div className="analytics-tabs" role="tablist" aria-label="Analytics sections">
        {([
          ['overview', 'Overview'],
          ['benchmarks', 'Benchmarks'],
          ['heatmaps', 'Heatmaps'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`pill ${tab === id ? 'pill--active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <section className="summary-strip readiness-strip" aria-label="Interview readiness">
            {readiness.categories.map((cat) => {
              const tierClass = cat.bestTier
                ? cat.bestTier.tone === 'good'
                  ? 'good-text'
                  : cat.bestTier.tone === 'warn'
                    ? 'warn-text'
                    : 'bad-text'
                : 'muted';
              return (
                <div key={cat.category} className="summary-item">
                  <span className="summary-label">{cat.shortLabel}</span>
                  {cat.bestScore !== null && cat.bestTier ? (
                    <>
                      <span className="summary-value">
                        {cat.category === 'quant_80_in_8' && cat.bestScore >= 0
                          ? `+${cat.bestScore}`
                          : cat.bestScore}{' '}
                        <span className={`readiness-tier ${tierClass}`}>{cat.bestTier.label}</span>
                      </span>
                      <span className="summary-sub">
                        {cat.sessionCount > 1 && cat.recentScore !== null
                          ? `Recent ${cat.recentScore} · `
                          : ''}
                        {cat.nextTier
                          ? `+${cat.pointsToNext} to ${cat.nextTier.label} (${cat.nextTier.minScore}+)`
                          : 'Top-tier pace'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="summary-value muted">{'\u2014'}</span>
                      <div className="toolbar-inline" style={{ justifyContent: 'space-between', gap: '8px' }}>
                        <span className="summary-sub">
                          {cat.unqualifiedCount > 0
                            ? `No std ${cat.category === 'quant_80_in_8' ? '80-in-8' : '120s'} run yet`
                            : `Target: ${cat.targetLine}+ ${cat.unit}`}
                        </span>
                        {onQuickPractice && (
                          <button
                            type="button"
                            className="btn btn-sm btn--ghost"
                            onClick={() => onQuickPractice(cat.category)}
                          >
                            Run
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </section>

          {scopedAttempts.length === 0 ? (
            <div className="empty-state" style={{ marginTop: '24px' }}>
              <p>Finish a session on Play to see your slowest patterns and personalized takeaways. You can browse interview score targets under Benchmarks right now.</p>
              <div className="toolbar-inline">
                <button type="button" className="btn btn--ghost" onClick={() => setTab('benchmarks')}>
                  View benchmarks
                </button>
                <button type="button" className="btn btn--primary" onClick={onStartAutoBandit}>
                  Start a session
                </button>
              </div>
            </div>
          ) : (
            <>
              {readiness.takeaways.length > 0 && (
                <section className="section-block">
                  <h2 className="section-heading">Key takeaways</h2>
                  <ul className="takeaway-list">
                    {readiness.takeaways.map((line, idx) => (
                      <li key={idx}>{line}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="section-block">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                  <div>
                    <h2 className="section-heading" style={{ margin: 0 }}>
                      Slowest patterns
                    </h2>
                    <span className="muted" style={{ fontSize: '0.75rem' }}>
                      Personal Par = your 25th-percentile clean solve speed {'\u00b7'} Near-misses = paused, backspaced, or retried before answering right
                    </span>
                  </div>
                  <div className="toolbar-inline" style={{ gap: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn--ghost"
                      onClick={handleExportAnki}
                    >
                      <DownloadIcon />
                      <span>Export Anki (.tsv)</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn--ghost"
                      onClick={() => setAdvancedOpen((v) => !v)}
                      aria-expanded={advancedOpen}
                    >
                      <span>Adaptive settings</span>
                      <ChevronIcon open={advancedOpen} />
                    </button>
                  </div>
                </div>

                {notice && (
                  <div className="notice-bar" role="status">
                    {notice}
                  </div>
                )}

                {advancedOpen && (
                  <div className="advanced-bar">
                    <div className="toolbar-inline" style={{ gap: '8px' }}>
                      <span className="muted" style={{ fontSize: '0.8125rem' }}>
                        Drill scheduler:
                      </span>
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
                    <span className="muted" style={{ fontSize: '0.75rem' }}>
                      Weights derive live from your last 30 attempts per pattern plus cross-day retention decay so idle skills resurface automatically.
                    </span>
                  </div>
                )}

                {dueSummaries.length > 0 && (
                  <div className="due-review-bar" role="region" aria-label="Skills due for review">
                    <span className="muted" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                      Due for review:
                    </span>
                    <div className="toolbar-inline" style={{ gap: '6px' }}>
                      {dueSummaries.map((row) => (
                        <button
                          key={row.tag}
                          type="button"
                          className="pill mono"
                          style={{ fontSize: '0.75rem', color: 'var(--warn-text)' }}
                          onClick={() => onDrillPattern(row.tag)}
                        >
                          {row.label} {'\u00b7'} {Math.round(row.daysSinceLast ?? 0)}d
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="table-scroll-hint muted" aria-hidden="true">
                  Swipe table {'\u2192'}
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Pattern</th>
                        <th className="num">Attempts</th>
                        {advancedOpen && <th className="num">Window</th>}
                        <th className="num">Avg speed</th>
                        <th className="num" title="Your 25th-percentile clean solve speed">
                          Personal Par
                        </th>
                        <th className="num">Time lost / 2m</th>
                        <th className="num">Mistakes</th>
                        <th className="num" title="Correct solves where you paused, stalled, backspaced, or retried">
                          Near-misses
                        </th>
                        {advancedOpen && <th className="num">Retention</th>}
                        {advancedOpen && <th>Drill share</th>}
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeSummaries.map((row) => {
                        const ageLabel =
                          row.daysSinceLast === null
                            ? '\u2014'
                            : row.daysSinceLast < 0.5
                              ? 'Today'
                              : row.daysSinceLast < 1.5
                                ? '1d'
                                : `${Math.round(row.daysSinceLast)}d`;
                        return (
                        <tr key={row.tag}>
                          <td>
                            {row.label}
                            {row.count < MIN_SAMPLES_FOR_STATS && (
                              <span
                                className="early-badge mono"
                                title={`Fewer than ${MIN_SAMPLES_FOR_STATS} attempts — early signal only`}
                              >
                                Early signal
                              </span>
                            )}
                            {row.retentionDue && row.daysSinceLast !== null && (
                              <span
                                className="due-badge mono"
                                title="Cross-day retention check due"
                              >
                                Due {'\u00b7'} {Math.round(row.daysSinceLast)}d
                              </span>
                            )}
                          </td>
                          <td
                            className="num muted"
                            title={
                              row.count > row.windowCount
                                ? `${row.windowCount} in recent window`
                                : undefined
                            }
                          >
                            {row.count}
                          </td>
                          {advancedOpen && (
                            <td className="num muted">{row.windowCount}/{row.count}</td>
                          )}
                          <td
                            className="num"
                            title={row.medianMs > 0 ? `${row.medianMs}ms` : 'No solved attempts yet'}
                          >
                            {formatSpeed(row.medianMs)}
                          </td>
                          <td
                            className="num muted"
                            title={
                              row.parMs !== null
                                ? `${row.parMs}ms personal P25 target`
                                : 'Needs 5 clean solves to set personal target'
                            }
                          >
                            {row.parMs !== null ? formatSpeed(row.parMs) : '\u2014'}
                          </td>
                          <td className={`num ${row.secondsLostPer120s >= 2 ? 'bad-text' : row.secondsLostPer120s > 0.5 ? 'warn-text' : 'good-text'}`}>
                            {row.secondsLostPer120s > 0 ? `+${row.secondsLostPer120s.toFixed(1)}s` : '0.0s'}
                          </td>
                          <td className={`num ${row.mistakeRate >= 0.18 ? 'bad-text' : 'muted'}`}>
                            {Math.round(row.mistakeRate * 100)}%
                          </td>
                          <td className={`num ${row.hesitationRate >= 0.25 ? 'warn-text' : 'muted'}`}>
                            {Math.round(row.hesitationRate * 100)}%
                          </td>
                          {advancedOpen && (
                            <td
                              className={`num ${row.retentionDue ? 'warn-text' : 'muted'}`}
                              title={
                                row.retrievability !== null && row.daysSinceLast !== null
                                  ? `Estimated retention ${Math.round(row.retrievability * 100)}% · last practiced ${ageLabel === 'Today' ? 'today' : `${ageLabel} ago`}`
                                  : 'No attempts yet'
                              }
                            >
                              {row.retrievability !== null
                                ? `${Math.round(row.retrievability * 100)}% \u00b7 ${ageLabel}`
                                : '\u2014'}
                            </td>
                          )}
                          {advancedOpen && (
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
                          )}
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
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {tab === 'benchmarks' && (
        <>
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div>
                <h2 className="section-heading" style={{ margin: 0 }}>
                  Score tiers by category
                </h2>
                <span className="muted" style={{ fontSize: '0.75rem' }}>
                  {activeBench.formatNote}. Best benchmark range: {activeBench.bestReference}
                </span>
              </div>
              <div className="pill-row" role="tablist" aria-label="Benchmark category">
                {([
                  ['classic', 'Classic 120s'],
                  ['quant_80_in_8', '80-in-8 Net'],
                  ['quant_sprint', 'Quant Sprint 120s'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={benchCat === id}
                    className={`pill ${benchCat === id ? 'pill--active' : ''}`}
                    onClick={() => setBenchCat(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th className="num">Score range</th>
                    <th>Typical pace</th>
                    <th>What it means</th>
                  </tr>
                </thead>
                <tbody>
                  {activeBench.tiers.map((tier) => {
                    const isCurrent = userBestTierId === tier.id;
                    const rangeStr =
                      tier.maxScore === null
                        ? `${tier.minScore}+`
                        : tier.minScore < 0
                          ? `≤ ${tier.maxScore}`
                          : `${tier.minScore}–${tier.maxScore}`;
                    const toneClass =
                      tier.tone === 'good'
                        ? 'good-text'
                        : tier.tone === 'warn'
                          ? 'warn-text'
                          : 'bad-text';
                    return (
                      <tr key={tier.id} className={isCurrent ? 'tier-row--current' : undefined}>
                        <td>
                          <span className={`status-chip ${toneClass}`}>
                            <span
                              className="status-dot"
                              style={{
                                background:
                                  tier.tone === 'good'
                                    ? 'var(--good)'
                                    : tier.tone === 'warn'
                                      ? 'var(--warn)'
                                      : 'var(--bad)',
                              }}
                            />
                            {tier.label}
                          </span>
                          {isCurrent && userBestForCat !== null && (
                            <span className="you-badge mono">Your best: {userBestForCat}</span>
                          )}
                        </td>
                        <td className="num">{rangeStr}</td>
                        <td className="mono muted" style={{ fontSize: '0.8125rem' }}>{tier.paceLabel}</td>
                        <td className="muted" style={{ fontSize: '0.8125rem', maxWidth: '42ch' }}>{tier.note}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="section-block">
            <div style={{ marginBottom: '12px' }}>
              <h2 className="section-heading" style={{ margin: 0 }}>
                Arithmetic pace reference
              </h2>
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Community-reported arithmetic pace references from standard 120s / 80-in-8 runs (not official hiring cutoffs)
              </span>
            </div>

            <div className="table-scroll-hint muted" aria-hidden="true">
              Swipe table {'\u2192'}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Firm</th>
                    <th>Assessment format</th>
                    <th className="num">Classic 120s</th>
                    <th className="num">80-in-8 Net</th>
                    <th className="num">Quant Sprint</th>
                    <th>Pace match</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPANY_BENCHMARKS.map((company) => {
                    const status = evaluateCompanyStatus(company, readiness.bestByCategory);
                    const sInfo = statusDisplay(status);
                    return (
                      <tr key={company.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{company.company}</div>
                          <div className="muted" style={{ fontSize: '0.75rem', marginTop: '2px', maxWidth: '34ch' }}>
                            {company.focus}
                          </div>
                        </td>
                        <td className="muted" style={{ fontSize: '0.8125rem', maxWidth: '28ch' }}>
                          {company.format}
                        </td>
                        <td className="num">{company.classicTarget}+</td>
                        <td className="num">
                          {company.eightyIn8Pass !== null
                            ? company.eightyIn8Strong !== null
                              ? `${company.eightyIn8Pass}+ (${company.eightyIn8Strong}+)`
                              : `${company.eightyIn8Pass}+`
                            : <span className="muted">{'\u2014'}</span>}
                        </td>
                        <td className="num">{company.quantSprintTarget}+</td>
                        <td>
                          <span className={`status-chip ${sInfo.textClass}`}>
                            <span className="status-dot" style={{ background: sInfo.dot }} />
                            {sInfo.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="muted" style={{ fontSize: '0.75rem', marginTop: '12px', maxWidth: '78ch' }}>
              Candidate-reported reference benchmarks, not official firm cutoffs. No trading firm sees your Zetamac score. Past ~75–80 on Classic 120s, returns diminish sharply—prioritize 80-in-8 accuracy, expected value, and probability prep.
            </p>
          </section>
        </>
      )}

      {tab === 'heatmaps' && (
        <section>
          {scopedAttempts.length === 0 ? (
            <div className="empty-state">
              <p>No attempts recorded for this filter yet. Finish a session to populate factor and operation heatmaps.</p>
              <button type="button" className="btn btn--primary" onClick={onStartAutoBandit}>
                Start a session
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                <h2 className="section-heading" style={{ margin: 0 }}>
                  Speed by operation and factor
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
              <div className="heatmap-legend muted">
                <span><i className="hm-swatch hm-good" /> Faster than par</span>
                <span><i className="hm-swatch hm-neutral" /> On par</span>
                <span><i className="hm-swatch hm-warn" /> Slightly slow</span>
                <span><i className="hm-swatch hm-bad-mid" /> Slow / errors</span>
                <span><i className="hm-swatch hm-bad-high" /> Major leak / misses</span>
                <span style={{ marginLeft: 'auto' }}>Click any cell to drill</span>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
