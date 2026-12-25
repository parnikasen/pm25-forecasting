import { scaleLinear } from "d3-scale";
import { useState } from "react";
import { Tooltip, useSize } from "../lib/ui";

const STEPS = [
  { label: "Persistence", detail: "Tomorrow equals today", mae: 12.97, part: "Baseline", kind: "baseline" },
  { label: "Ridge, Kolkata only", detail: "Ties with persistence; not significantly different", mae: 13.13, part: "Part 2", kind: "old" },
  { label: "LightGBM, Kolkata only", detail: "Over-predicts by about 10 µg/m³ after learning from one polluted winter", mae: 15.79, part: "Part 2", kind: "old" },
  { label: "LightGBM, Kolkata, log scale", detail: "Predicting relative changes removes part of the bias", mae: 12.96, part: "Part 2b", kind: "old" },
  { label: "Ridge, 17 cities", detail: "Pooling helps a linear model too: 9.2% better than persistence", mae: 11.78, part: "Part 2b", kind: "new" },
  { label: "LightGBM, 17 cities", detail: "11.0% better than persistence; bootstrap 95% CI excludes zero", mae: 11.55, part: "Part 2b", kind: "best" },
  { label: "+ tomorrow's weather*", detail: "Upper bound with observed weather standing in for a weather forecast", mae: 10.98, part: "Part 2b", kind: "new" },
];

export function RoadChart() {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelW = 196;
  const rowH = 34;
  const barH = 18;
  const top = 22;
  const iw = Math.max(10, width - labelW - 56);
  const x = scaleLinear().domain([0, 17]).range([0, iw]);
  const height = top + STEPS.length * rowH + 30;
  const bottom = top + STEPS.length * rowH;
  const fill = (kind: string) => (kind === "best" || kind === "new" ? "var(--forecast)" : kind === "baseline" ? "var(--persistence)" : "var(--axis)");

  const bar = (w: number, y: number) => {
    const r = Math.min(4, w / 2);
    return `M0,${y} H${w - r} Q${w},${y} ${w},${y + r} V${y + barH - r} Q${w},${y + barH} ${w - r},${y + barH} H0 Z`;
  };

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Kolkata winter test MAE by model">
          <g transform={`translate(${labelW},0)`}>
            {x.ticks(6).map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={top} y2={bottom} stroke="var(--grid)" />
                <text className="axis-text" x={x(t)} y={bottom + 16} textAnchor="middle">
                  {t}
                </text>
              </g>
            ))}
            <line x1={0} x2={0} y1={top - 4} y2={bottom} stroke="var(--axis)" />
            <line x1={x(12.97)} x2={x(12.97)} y1={top - 6} y2={bottom} stroke="var(--ink)" strokeDasharray="4 3" strokeWidth={1.5} />
            <text className="axis-text" x={x(12.97)} y={top - 10} textAnchor="middle" style={{ fill: "var(--ink)" }}>
              persistence 12.97
            </text>
          </g>
          {STEPS.map((s, i) => {
            const y = top + i * rowH + (rowH - barH) / 2;
            return (
              <g key={s.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={0} y={top + i * rowH} width={width} height={rowH} rx={6} fill={hover === i ? "var(--accent-wash)" : "transparent"} />
                <text className={`row-label${s.kind === "best" ? " selected" : ""}`} x={8} y={y + barH / 2} dy="0.34em">
                  {s.label}
                </text>
                <g transform={`translate(${labelW},0)`}>
                  <path d={bar(x(s.mae), y)} fill={fill(s.kind)} />
                  <text className="value-label" x={x(s.mae) + 8} y={y + barH / 2} dy="0.34em" style={{ fill: "var(--ink)" }}>
                    {s.mae.toFixed(2)}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && (
        <Tooltip x={labelW + x(STEPS[hover].mae)} y={top + hover * rowH + rowH} width={width}>
          <div className="tt-title">{STEPS[hover].label}</div>
          <div className="muted small">{STEPS[hover].part}</div>
          <div className="tt-note" style={{ color: "var(--ink)" }}>
            MAE <strong>{STEPS[hover].mae.toFixed(2)}</strong> µg/m³
          </div>
          <div className="tt-note">{STEPS[hover].detail}</div>
        </Tooltip>
      )}
    </div>
  );
}
