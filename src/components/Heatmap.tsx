import type { OperationHeatmap } from '../engine/analytics';
import type { PatternTag } from '../engine/types';

interface HeatmapProps {
  heatmap: OperationHeatmap;
  onSelectPattern: (tag: PatternTag) => void;
}

function cellToneClass(count: number, deltaMs: number, mistakeRate: number): string {
  if (count === 0) return 'hm-empty';
  if (mistakeRate >= 0.25 || deltaMs >= 1100) return 'hm-bad-high';
  if (mistakeRate >= 0.12 || deltaMs >= 550) return 'hm-bad-mid';
  if (deltaMs >= 180) return 'hm-warn';
  if (deltaMs <= -100) return 'hm-good';
  return 'hm-neutral';
}

export function Heatmap({ heatmap, onSelectPattern }: HeatmapProps) {
  return (
    <div className="heatmap-scroll">
      <table className="heatmap-table">
        <thead>
          <tr>
            <th>Pattern</th>
            {heatmap.cols.map((col) => (
              <th key={col}>{col}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {heatmap.rows.map((rowLabel, rIdx) => {
            const colsLen = heatmap.cols.length;
            const rowCells = heatmap.cells.slice(rIdx * colsLen, (rIdx + 1) * colsLen);
            return (
              <tr key={rowLabel}>
                <td className="heatmap-row-label">{rowLabel}</td>
                {rowCells.map((cell) => {
                  const tone = cellToneClass(cell.count, cell.deltaMs, cell.mistakeRate);
                  return (
                    <td key={cell.key} className={`heatmap-cell ${tone}`}>
                      <button
                        type="button"
                        className="heatmap-cell-btn"
                        onClick={() => onSelectPattern(cell.drillTag)}
                        title={
                          cell.count > 0
                            ? `${cell.rowLabel} (${cell.colLabel}): ${cell.medianMs}ms median, par ${cell.parMs}ms, ${cell.count} samples. Click to drill.`
                            : `Drill ${cell.rowLabel}`
                        }
                      >
                        <span>{cell.count > 0 ? `${cell.medianMs}ms` : '—'}</span>
                        {cell.count > 0 && (
                          <span className="heatmap-count">n={cell.count}</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
