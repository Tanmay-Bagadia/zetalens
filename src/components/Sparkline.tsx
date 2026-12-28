import { useState } from 'react';

export interface SparkPoint {
  readonly label: string;
  readonly value: number;
  readonly detail: string;
}

export interface SparkReferenceLine {
  readonly value: number;
  readonly label: string;
}

interface SparklineProps {
  points: readonly SparkPoint[];
  unit?: string;
  decimals?: number;
  height?: number;
  colorVar?: string;
  connectLine?: boolean;
  referenceLine?: SparkReferenceLine;
  emptyText?: string;
  hintText?: string;
}

export function Sparkline({
  points,
  unit = '',
  decimals = 0,
  height = 148,
  colorVar = 'var(--ink)',
  connectLine = true,
  referenceLine,
  emptyText = 'Not enough data yet.',
  hintText = 'Hover a point for exact values.',
}: SparklineProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="muted" style={{ fontSize: '0.8125rem', padding: '18px 0' }}>
        {emptyText}
      </div>
    );
  }

  const width = 760;
  const padL = 48;
  const padR = 24;
  const padT = 18;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxLabelChars = Math.max(...points.map((p) => p.label.length));
  const maxVisibleLabels = maxLabelChars >= 9 ? 6 : 8;
  const labelStep =
    points.length <= maxVisibleLabels ? 1 : Math.ceil(points.length / maxVisibleLabels);

  const vals = points.map((p) => p.value);
  if (referenceLine !== undefined) {
    vals.push(referenceLine.value);
  }
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad =
    rawMin === rawMax
      ? Math.max(1, Math.abs(rawMin) * 0.15)
      : (rawMax - rawMin) * 0.1;
  const minVal = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
  const maxVal = rawMax + pad;
  const span = Math.max(1e-6, maxVal - minVal);

  const xFor = (i: number) =>
    points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.value).toFixed(1)}`)
    .join(' ');

  const ticks = [minVal, minVal + span / 2, maxVal];
  const hovered = hoverIdx !== null ? points[hoverIdx] ?? null : null;

  const fmtTick = (v: number) => `${decimals > 0 ? v.toFixed(decimals) : Math.round(v)}${unit}`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: `${height}px`, display: 'block' }}
        role="img"
        aria-label="Performance trend line"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {ticks.map((t, i) => {
          const y = yFor(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--hairline)"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {fmtTick(t)}
              </text>
            </g>
          );
        })}

        {referenceLine !== undefined && (
          <g>
            <line
              x1={padL}
              y1={yFor(referenceLine.value)}
              x2={width - padR}
              y2={yFor(referenceLine.value)}
              stroke="var(--good-text)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.72"
            />
            <text
              x={width - padR}
              y={Math.max(10, yFor(referenceLine.value) - 4)}
              textAnchor="end"
              fill="var(--good-text)"
              fontSize="10"
              fontFamily="var(--font-mono)"
            >
              {referenceLine.label}
            </text>
          </g>
        )}

        {connectLine && points.length > 1 && (
          <path
            d={pathD}
            fill="none"
            stroke={colorVar}
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.map((p, i) => {
          const cx = xFor(i);
          const cy = yFor(p.value);
          const active = hoverIdx === i;
          return (
            <g key={i}>
              <circle
                cx={cx}
                cy={cy}
                r={active ? 4.5 : 3}
                fill={active ? colorVar : 'var(--surface)'}
                stroke={colorVar}
                strokeWidth="1.5"
              />
              <circle
                cx={cx}
                cy={cy}
                r={14}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                style={{ cursor: 'crosshair' }}
              />
              {(i === 0 ||
                i === points.length - 1 ||
                (i % labelStep === 0 && points.length - 1 - i >= Math.ceil(labelStep * 0.6))) && (
                <text
                  x={cx}
                  y={height - 6}
                  textAnchor={
                    points.length === 1
                      ? 'middle'
                      : i === 0
                        ? 'start'
                        : i === points.length - 1
                          ? 'end'
                          : 'middle'
                  }
                  fill="var(--ink-muted)"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="chart-legend" style={{ minHeight: '1.2em', marginTop: '4px' }}>
        {hovered ? `${hovered.label}: ${hovered.detail}` : hintText}
      </div>
    </div>
  );
}
