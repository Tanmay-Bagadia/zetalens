import type { OperationHeatmap } from '../engine/analytics';
import { formatSpeed } from '../engine/benchmarks';
import { HEATMAP_RATIO } from '../engine/config';
import type { PatternTag } from '../engine/types';

interface HeatmapProps {
  heatmap: OperationHeatmap;
  onSelectPattern: (tag: PatternTag) => void;
}

function cellToneClass(
  count: number,
  medianMs: number | null,
  ratio: number | null,
  mistakeRate: number,
): string {
  if (count === 0) return 'hm-empty';
  if (medianMs === null) return 'hm-bad-high';
  if (
    mistakeRate >= HEATMAP_RATIO.mistakeHigh ||
    (ratio !== null && ratio > HEATMAP_RATIO.badMidMax)
  ) {
    return 'hm-bad-high';
  }
  if (
    mistakeRate >= HEATMAP_RATIO.mistakeMid ||
    (ratio !== null && ratio > HEATMAP_RATIO.warnMax)
  ) {
    return 'hm-bad-mid';
  }
  if (ratio !== null && ratio > HEATMAP_RATIO.neutralMax) return 'hm-warn';
  if (ratio !== null && ratio <= HEATMAP_RATIO.goodMax) return 'hm-good';
  return 'hm-neutral';
}

export function Heatmap({ heatmap, onSelectPattern }: HeatmapProps) {
  return (
    <>
      <div className="table-scroll-hint muted" aria-hidden="true">
        Swipe table {'\u2192'}
      </div>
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
                    const tone = cellToneClass(
                      cell.count,
                      cell.medianMs,
                      cell.ratio,
                      cell.mistakeRate,
                    );
                    const valueLabel =
                      cell.count === 0
                        ? '\u2014'
                        : cell.medianMs !== null
                          ? formatSpeed(cell.medianMs)
                          : 'Miss';
                    const targetLabel =
                      cell.parMs !== null ? `${cell.parMs}ms personal par` : 'par calibrating';
                    const title =
                      cell.count === 0
                        ? `Drill ${cell.rowLabel}`
                        : cell.medianMs !== null
                          ? `${cell.rowLabel} (${cell.colLabel}): ${cell.medianMs}ms median, ${targetLabel}, ${cell.count} samples. Click to drill.`
                          : `${cell.rowLabel} (${cell.colLabel}): 0/${cell.count} solved cleanly. Click to drill.`;
                    return (
                      <td key={cell.key} className={`heatmap-cell ${tone}`}>
                        <button
                          type="button"
                          className="heatmap-cell-btn"
                          onClick={() => onSelectPattern(cell.drillTag)}
                          title={title}
                        >
                          <span
                            className={
                              cell.count > 0 && cell.medianMs === null ? 'bad-text' : undefined
                            }
                          >
                            {valueLabel}
                          </span>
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
    </>
  );
}
