import { isDefaultClassicBounds } from '../engine/benchmarks';
import { DEFAULT_CLASSIC_BOUNDS, type ClassicBounds, type Operation } from '../engine/types';

interface CustomRangesPanelProps {
  bounds: ClassicBounds;
  onChange: (next: ClassicBounds) => void;
}

const OP_LABELS: readonly { id: Operation; label: string }[] = [
  { id: 'add', label: 'Add (+)' },
  { id: 'sub', label: 'Sub (−)' },
  { id: 'mul', label: 'Mul (×)' },
  { id: 'div', label: 'Div (÷)' },
];

export function CustomRangesPanel({ bounds, onChange }: CustomRangesPanelProps) {
  const updateNum = (field: keyof ClassicBounds, value: string) => {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return;
    onChange({ ...bounds, [field]: Math.max(1, Math.min(999, parsed)) });
  };

  const normalizePair = (minKey: keyof ClassicBounds, maxKey: keyof ClassicBounds) => {
    const minVal = bounds[minKey] as number;
    const maxVal = bounds[maxKey] as number;
    if (minVal > maxVal) {
      onChange({ ...bounds, [minKey]: maxVal, [maxKey]: minVal });
    }
  };

  const hasReversed =
    bounds.addMinA > bounds.addMaxA ||
    bounds.addMinB > bounds.addMaxB ||
    bounds.mulMinA > bounds.mulMaxA ||
    bounds.mulMinB > bounds.mulMaxB;

  const toggleOp = (op: Operation) => {
    const has = bounds.ops.includes(op);
    if (has && bounds.ops.length === 1) return; // keep at least 1 op active
    const nextOps = has ? bounds.ops.filter((o) => o !== op) : [...bounds.ops, op];
    onChange({ ...bounds, ops: nextOps });
  };

  return (
    <div className="ranges-panel" role="region" aria-label="Custom problem ranges">
      <div className="range-group">
        <span className="range-label">Addition operand A (and Sub answer)</span>
        <div className="range-inputs">
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Addition A minimum"
            value={bounds.addMinA}
            onChange={(e) => updateNum('addMinA', e.target.value)}
            onBlur={() => normalizePair('addMinA', 'addMaxA')}
          />
          <span className="muted">to</span>
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Addition A maximum"
            value={bounds.addMaxA}
            onChange={(e) => updateNum('addMaxA', e.target.value)}
            onBlur={() => normalizePair('addMinA', 'addMaxA')}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Addition operand B</span>
        <div className="range-inputs">
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Addition B minimum"
            value={bounds.addMinB}
            onChange={(e) => updateNum('addMinB', e.target.value)}
            onBlur={() => normalizePair('addMinB', 'addMaxB')}
          />
          <span className="muted">to</span>
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Addition B maximum"
            value={bounds.addMaxB}
            onChange={(e) => updateNum('addMaxB', e.target.value)}
            onBlur={() => normalizePair('addMinB', 'addMaxB')}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Multiplication factor A (and Divisor)</span>
        <div className="range-inputs">
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Multiplication A minimum"
            value={bounds.mulMinA}
            onChange={(e) => updateNum('mulMinA', e.target.value)}
            onBlur={() => normalizePair('mulMinA', 'mulMaxA')}
          />
          <span className="muted">to</span>
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Multiplication A maximum"
            value={bounds.mulMaxA}
            onChange={(e) => updateNum('mulMaxA', e.target.value)}
            onBlur={() => normalizePair('mulMinA', 'mulMaxA')}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Multiplication factor B (and Quotient)</span>
        <div className="range-inputs">
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Multiplication B minimum"
            value={bounds.mulMinB}
            onChange={(e) => updateNum('mulMinB', e.target.value)}
            onBlur={() => normalizePair('mulMinB', 'mulMaxB')}
          />
          <span className="muted">to</span>
          <input
            type="number"
            min={1}
            max={999}
            className="num-input"
            aria-label="Multiplication B maximum"
            value={bounds.mulMaxB}
            onChange={(e) => updateNum('mulMaxB', e.target.value)}
            onBlur={() => normalizePair('mulMinB', 'mulMaxB')}
          />
        </div>
      </div>

      {hasReversed && (
        <div className="warn-text" style={{ gridColumn: '1 / -1', fontSize: '0.75rem' }} role="status">
          Min is greater than max — bounds will be swapped automatically.
        </div>
      )}

      <div className="range-group" style={{ gridColumn: '1 / -1' }}>
        <span className="range-label">Operations</span>
        <div className="toolbar-inline" style={{ justifyContent: 'space-between', width: '100%' }}>
          <div className="toolbar-inline">
            {OP_LABELS.map((item) => {
              const active = bounds.ops.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`pill ${active ? 'pill--active' : ''}`}
                  onClick={() => toggleOp(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          {!isDefaultClassicBounds(bounds) && (
            <button
              type="button"
              className="btn btn-sm btn--ghost"
              onClick={() => onChange(DEFAULT_CLASSIC_BOUNDS)}
            >
              Reset defaults
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
