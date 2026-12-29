import { useEffect, useRef } from 'react';
import { formatHesitationDetail } from '../engine/benchmarks';
import { getMethodsForQuestion } from '../engine/methods/registry';
import { deserializeRational, formatDisplay } from '../engine/rational';
import type { AttemptRecord, HesitationInfo, PatternTag, Question } from '../engine/types';
import { CloseIcon, StarIcon } from './Icons';

interface MethodsDrawerProps {
  attempt: AttemptRecord | null;
  hesitation?: HesitationInfo | null;
  starredMethods: Record<string, string>;
  onToggleStar: (patternKey: string, methodId: string) => void;
  onClose: () => void;
  onStep?: (dir: -1 | 1) => void;
  onDrillPattern?: (tag: PatternTag) => void;
}

function attemptToQuestion(a: AttemptRecord): Question {
  return {
    id: a.id,
    canonicalKey: a.canonicalKey,
    mode: a.mode,
    op: a.op,
    kind: a.kind,
    left: deserializeRational(a.left),
    right: deserializeRational(a.right),
    eqResult: deserializeRational(a.eqResult),
    answer: deserializeRational(a.answer),
    integerOnly: a.integerOnly,
    display: a.display,
    acceptedForms: a.acceptedForms,
    patternTags: a.patternTags,
    primaryTag: a.primaryTag,
  };
}

export function MethodsDrawer({
  attempt,
  hesitation,
  starredMethods,
  onToggleStar,
  onClose,
  onStep,
  onDrillPattern,
}: MethodsDrawerProps) {
  const open = attempt !== null;
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyPosition = document.body.style.position;
    const prevBodyTop = document.body.style.top;
    const prevBodyLeft = document.body.style.left;
    const prevBodyRight = document.body.style.right;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';

    const scrimEl = scrimRef.current;
    const panelEl = panelRef.current;
    const blockScroll = (e: Event) => {
      e.preventDefault();
    };
    const guardPanelWheel = (e: WheelEvent) => {
      if (!panelEl) return;
      if (panelEl.scrollHeight <= panelEl.clientHeight + 1) {
        e.preventDefault();
        return;
      }
      const atTop = panelEl.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        panelEl.scrollTop + panelEl.clientHeight >= panelEl.scrollHeight - 1 && e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    };

    scrimEl?.addEventListener('wheel', blockScroll, { passive: false });
    scrimEl?.addEventListener('touchmove', blockScroll, { passive: false });
    panelEl?.addEventListener('wheel', guardPanelWheel, { passive: false });

    return () => {
      scrimEl?.removeEventListener('wheel', blockScroll);
      scrimEl?.removeEventListener('touchmove', blockScroll);
      panelEl?.removeEventListener('wheel', guardPanelWheel);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.position = prevBodyPosition;
      document.body.style.top = prevBodyTop;
      document.body.style.left = prevBodyLeft;
      document.body.style.right = prevBodyRight;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowUp' && onStep) {
        e.preventDefault();
        onStep(-1);
      } else if (e.key === 'ArrowDown' && onStep) {
        e.preventDefault();
        onStep(1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose, onStep]);

  const question = attempt ? attemptToQuestion(attempt) : null;
  const starredId = attempt ? starredMethods[attempt.primaryTag] ?? null : null;
  const methods = question ? getMethodsForQuestion(question, starredId, 3) : [];
  const lowestCostId =
    methods.length > 0
      ? [...methods].sort((a, b) => a.cognitiveCost - b.cognitiveCost)[0]?.id ?? null
      : null;

  return (
    <>
      <div
        ref={scrimRef}
        className={`drawer-scrim ${open ? 'drawer-scrim--open' : ''}`}
        onClick={onClose}
        aria-hidden={!open}
      />
      <aside
        ref={panelRef}
        className={`drawer-panel ${open ? 'drawer-panel--open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Mental math methods"
        aria-hidden={!open}
      >
        {attempt && question && (
          <>
            <div className="drawer-header">
              <div>
                <h2 className="drawer-eq">{attempt.display}</h2>
                <div className="mono muted" style={{ fontSize: '0.8125rem', marginTop: '6px' }}>
                  Answer {formatDisplay(question.answer, question.kind === 'fraction_op')}
                </div>
                <div className="mono muted" style={{ fontSize: '0.75rem', marginTop: '4px' }}>
                  {attempt.totalMs}ms total ({attempt.thinkMs}ms think, {attempt.typeMs}ms type)
                </div>
                {hesitation?.isHesitation && (
                  <div className="mono warn-text" style={{ fontSize: '0.75rem', marginTop: '4px' }}>
                    Near-miss {'\u00b7'} {formatHesitationDetail(hesitation, attempt)}
                  </div>
                )}
                {attempt.wrongAttempts.length > 0 && (
                  <div className="mono bad-text" style={{ fontSize: '0.75rem', marginTop: '4px' }}>
                    Wrong tries: {attempt.wrongAttempts.join(', ')}
                  </div>
                )}
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close drawer">
                <CloseIcon />
              </button>
            </div>

            <div className="drawer-body">
              {onDrillPattern && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="muted" style={{ fontSize: '0.75rem' }}>
                    Strategies ordered by cognitive cost
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      onClose();
                      onDrillPattern(attempt.primaryTag);
                    }}
                  >
                    Drill pattern
                  </button>
                </div>
              )}

              {methods.map((method) => {
                const isRec = method.id === lowestCostId;
                const isStarred = starredId === method.id;
                return (
                  <section
                    key={method.id}
                    className={`method-card ${isRec ? 'method-card--rec' : ''}`}
                  >
                    <div className="method-card-head">
                      <div>
                        <h3 className="method-name">{method.name}</h3>
                        {isRec && <span className="method-badge">Recommended</span>}
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => onToggleStar(attempt.primaryTag, method.id)}
                        aria-label={isStarred ? 'Unstar preferred method' : 'Star preferred method'}
                        title={isStarred ? 'Preferred for this pattern' : 'Save as preferred'}
                        style={{ color: isStarred ? 'var(--warn-text)' : undefined }}
                      >
                        <StarIcon filled={isStarred} />
                      </button>
                    </div>
                    <p className="method-summary">{method.summary}</p>
                    <ol className="method-steps">
                      {method.steps.map((s, idx) => (
                        <li key={idx} className="method-step">
                          <span className="method-step-label">{s.label}</span>
                          <span className="method-step-expr">{s.expression}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}

              <div className="muted" style={{ fontSize: '0.75rem' }}>
                Use <span className="keycap">Up</span> / <span className="keycap">Down</span> to step
                through rows, <span className="keycap">Esc</span> to close.
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
