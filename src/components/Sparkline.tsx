import { useState } from 'react';

export interface SparkPoint {
  readonly label: string;
  readonly value: number;
  readonly detail: string;
}

interface SparklineProps {
  points: readonly SparkPoint[];
  unit?: string;
  height?: number;
  colorVar?: string;
  emptyText?: string;
}

export function Sparkline({
  points,
  unit = '',
  height = 148,
  colorVar = 'var(--ink)',
  emptyText = 'Not enough data yet.',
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
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals = points.map((p) => p.value);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const minVal = rawMin === rawMax ? Math.max(0, rawMin - 1) : Math.max(0, rawMin * 0.9);
  const maxVal = rawMin === rawMax ? rawMax + 1 : rawMax * 1.08;
  const span = Math.max(1e-6, maxVal - minVal);

  const xFor = (i: number) =>
    points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.value).toFixed(1)}`)
    .join(' ');

  const ticks = [minVal, minVal + span / 2, maxVal];
  const hovered = hoverIdx !== null ? points[hoverIdx] ?? null : null;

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
                {`${Math.round(t)}${unit}`}
              </text>
            </g>
          );
        })}

        {points.length > 1 && (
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
              {(points.length <= 10 || i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 6) === 0) && (
                <text
                  x={cx}
                  y={height - 6}
                  textAnchor="middle"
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
        {hovered ? `${hovered.label}: ${hovered.detail}` : 'Hover a point for exact values.'}
      </div>
    </div>
  );
}
