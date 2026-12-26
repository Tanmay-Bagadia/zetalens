import type { ClassicBounds, Operation } from '../engine/types';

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
    onChange({ ...bounds, [field]: Math.max(0, Math.min(999, parsed)) });
  };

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
            className="num-input"
            aria-label="Addition A minimum"
            value={bounds.addMinA}
            onChange={(e) => updateNum('addMinA', e.target.value)}
          />
          <span className="muted">to</span>
          <input
            type="number"
            className="num-input"
            aria-label="Addition A maximum"
            value={bounds.addMaxA}
            onChange={(e) => updateNum('addMaxA', e.target.value)}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Addition operand B</span>
        <div className="range-inputs">
          <input
            type="number"
            className="num-input"
            aria-label="Addition B minimum"
            value={bounds.addMinB}
            onChange={(e) => updateNum('addMinB', e.target.value)}
          />
          <span className="muted">to</span>
          <input
            type="number"
            className="num-input"
            aria-label="Addition B maximum"
            value={bounds.addMaxB}
            onChange={(e) => updateNum('addMaxB', e.target.value)}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Multiplication factor A (and Divisor)</span>
        <div className="range-inputs">
          <input
            type="number"
            className="num-input"
            aria-label="Multiplication A minimum"
            value={bounds.mulMinA}
            onChange={(e) => updateNum('mulMinA', e.target.value)}
          />
          <span className="muted">to</span>
          <input
            type="number"
            className="num-input"
            aria-label="Multiplication A maximum"
            value={bounds.mulMaxA}
            onChange={(e) => updateNum('mulMaxA', e.target.value)}
          />
        </div>
      </div>

      <div className="range-group">
        <span className="range-label">Multiplication factor B (and Quotient)</span>
        <div className="range-inputs">
          <input
            type="number"
            className="num-input"
            aria-label="Multiplication B minimum"
            value={bounds.mulMinB}
            onChange={(e) => updateNum('mulMinB', e.target.value)}
          />
          <span className="muted">to</span>
          <input
            type="number"
            className="num-input"
            aria-label="Multiplication B maximum"
            value={bounds.mulMaxB}
            onChange={(e) => updateNum('mulMaxB', e.target.value)}
          />
        </div>
      </div>

      <div className="range-group" style={{ gridColumn: '1 / -1' }}>
        <span className="range-label">Operations</span>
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
      </div>
    </div>
  );
}
