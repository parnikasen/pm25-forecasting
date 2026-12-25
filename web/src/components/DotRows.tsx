import { scaleLinear } from "d3-scale";
import { type ReactNode, useState } from "react";
import { Tooltip, useSize } from "../lib/ui";

export interface DotRow {
  key: string;
  label: string;
  a: number;
  b: number;
  right: ReactNode;
  rightClass?: string;
  tooltip: ReactNode;
}

interface Props {
  rows: DotRow[];
  domain: [number, number];
  selected?: string;
  onSelect?: (key: string) => void;
  tickFormat: (v: number) => string;
  axisTitle: string;
  references?: { value: number; label: string; color: string; dash?: string }[];
  zero?: boolean;
}

export function DotRows({ rows, domain, selected, onSelect, tickFormat, axisTitle, references = [], zero }: Props) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelW = 156;
  const rightW = 76;
  const rowH = 30;
  const top = references.length ? 26 : 8;
  const iw = Math.max(10, width - labelW - rightW);
  const height = top + rows.length * rowH + 34;
  const x = scaleLinear().domain(domain).range([0, iw]).nice();
  const [lo, hi] = x.domain();
  const clampX = (v: number) => x(Math.max(lo, Math.min(hi, v)));
  const ticks = x.ticks(Math.max(3, Math.floor(iw / 80)));
  const bottom = top + rows.length * rowH;

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={axisTitle}>
          <g transform={`translate(${labelW},0)`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={top} y2={bottom} stroke="var(--grid)" />
                <text className="axis-text" x={x(t)} y={bottom + 16} textAnchor="middle">
                  {tickFormat(t)}
                </text>
              </g>
            ))}
            <text className="axis-title" x={iw / 2} y={bottom + 32} textAnchor="middle">
              {axisTitle}
            </text>
            {zero && <line x1={x(0)} x2={x(0)} y1={top - 4} y2={bottom} stroke="var(--ink-2)" strokeWidth={1.2} />}
            {references.map((r, k) => (
              <g key={r.label}>
                <line x1={x(r.value)} x2={x(r.value)} y1={top - 4} y2={bottom} stroke={r.color} strokeWidth={1.5} strokeDasharray={r.dash ?? "4 3"} />
                <text className="axis-text" x={x(r.value)} y={top - 8 - k * 0} textAnchor={k % 2 ? "start" : "end"} dx={k % 2 ? 4 : -4} style={{ fill: "var(--ink)" }}>
                  {r.label}
                </text>
              </g>
            ))}
          </g>
          {rows.map((row, r) => {
            const cy = rowH / 2;
            const active = hover === r || row.key === selected;
            const xa = clampX(row.a);
            const xb = clampX(row.b);
            const clipped = row.a < lo || row.a > hi;
            return (
              <g
                key={row.key}
                className="row-glide"
                style={{ transform: `translateY(${top + r * rowH}px)` }}
                onMouseEnter={() => setHover(r)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(row.key)}
              >
                <rect x={0} y={0} width={width} height={rowH} rx={6} fill={active ? "var(--accent-wash)" : "transparent"} style={{ cursor: onSelect ? "pointer" : "default", transition: "fill 0.2s" }} />
                {row.key === selected && <rect x={0} y={cy - 9} width={3} height={18} rx={1.5} fill="var(--accent)" />}
                <text className={`row-label${row.key === selected ? " selected" : ""}`} x={10} y={cy} dy="0.34em">
                  {row.label}
                </text>
                <g transform={`translate(${labelW},0)`}>
                  <rect className="glide-slow" y={cy - 1} height={2} fill="var(--axis)" style={{ x: Math.min(xa, xb), width: Math.abs(xb - xa) } as React.CSSProperties} />
                  <circle className="glide-slow" r={5.5} fill="var(--surface)" stroke="var(--persistence)" strokeWidth={2} style={{ transform: `translate(${xa}px, ${cy}px)` }} />
                  <circle className="glide-slow" r={active ? 7 : 6} fill="var(--forecast)" stroke="var(--surface)" strokeWidth={2} style={{ transform: `translate(${xb}px, ${cy}px)` }} />
                  {clipped && (
                    <text className="axis-text" x={xa} y={cy - 9} textAnchor="middle">
                      {row.a > hi ? "→" : "←"}
                    </text>
                  )}
                </g>
                <text className={`value-label ${row.rightClass ?? ""}`} x={width - 6} y={cy} dy="0.34em" textAnchor="end">
                  {row.right}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && (
        <Tooltip x={labelW + clampX(rows[hover].b)} y={top + hover * rowH + rowH} width={width}>
          {rows[hover].tooltip}
        </Tooltip>
      )}
    </div>
  );
}
