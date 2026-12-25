import { max, range as seq } from "d3-array";
import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";
import { useState } from "react";
import { dayToDate, indexOf, LOCKDOWN_DATE, type LockdownSeries, type Num, PHASES, rolling } from "../lib/data";
import { fmtDayMonth, fmtLong, fmtNum, fmtPct, resolveLabels, svgPoint, Tooltip, useSize } from "../lib/ui";

interface Props {
  series: LockdownSeries;
  start: number;
}

export function LockdownChart({ series, start }: Props) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const observed = rolling(series.observed, 7, 4);
  const expected = rolling(series.expected, 7, 4);
  const n = observed.length;
  const height = 340;
  const m = { top: 26, right: 116, bottom: 28, left: 40 };
  const iw = Math.max(10, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const idx = seq(0, n);
  const values = [...observed, ...expected].filter((v): v is number => v != null);
  const y = scaleLinear().domain([0, (max(values) ?? 10) * 1.1]).range([ih, 0]).nice();
  const x = scaleUtc().domain([dayToDate(start, 0), dayToDate(start, n - 1)]).range([0, iw]);
  const xi = (i: number) => x(dayToDate(start, i));
  const path = (arr: Num[]) => line<number>().defined((i) => arr[i] != null).x(xi).y((i) => y(arr[i] as number))(idx) ?? "";
  const lockdown = indexOf(start, LOCKDOWN_DATE);
  const last = (arr: Num[]) => {
    for (let i = n - 1; i >= 0; i--) if (arr[i] != null) return arr[i] as number;
    return 0;
  };
  const endY = resolveLabels(
    [
      { key: "observed", y: y(last(observed)) },
      { key: "expected", y: y(last(expected)) },
    ],
    16,
    6,
    ih - 4,
  );
  const indexAt = (px: number) => Math.max(0, Math.min(n - 1, Math.round(((px - m.left) / iw) * (n - 1))));
  const unit = series.pollutant === "NO2" ? "NO₂" : "PM2.5";

  return (
    <div className="chart" ref={ref}>
      <div className="legend" aria-hidden="true">
        <span className="legend-item" style={{ color: "var(--observed)" }}>
          <span className="legend-line" />
          <span style={{ color: "var(--ink-2)" }}>Observed</span>
        </span>
        <span className="legend-item" style={{ color: "var(--counterfactual)" }}>
          <span className="legend-line dashed" />
          <span style={{ color: "var(--ink-2)" }}>Counterfactual: expected from weather, without a lockdown</span>
        </span>
      </div>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${unit} in ${series.city}, observed against the no-lockdown counterfactual`}>
          <g transform={`translate(${m.left},${m.top})`}>
            {PHASES.map((p, k) => {
              const a = Math.max(0, indexOf(start, p.start));
              const b = Math.min(n - 1, indexOf(start, p.end));
              return (
                <g key={p.name}>
                  <rect x={xi(a)} y={0} width={Math.max(0, xi(b) - xi(a))} height={ih} fill={k % 2 ? "var(--surface-2)" : "var(--accent-wash)"} />
                  <text className="band-label" x={(xi(a) + xi(b)) / 2} y={-8} textAnchor="middle">
                    {p.name}
                  </text>
                </g>
              );
            })}
            {y.ticks(5).map((t) => (
              <g key={t}>
                <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
                <text className="axis-text" x={-8} y={y(t)} dy="0.32em" textAnchor="end">
                  {t}
                </text>
              </g>
            ))}
            <line x1={0} x2={iw} y1={ih} y2={ih} stroke="var(--axis)" />
            {x.ticks(Math.max(2, Math.floor(iw / 90))).map((t) => (
              <text key={+t} className="axis-text" x={x(t)} y={ih + 18} textAnchor="middle">
                {fmtDayMonth(t)}
              </text>
            ))}
            <line x1={xi(lockdown)} x2={xi(lockdown)} y1={0} y2={ih} stroke="var(--ink)" strokeWidth={1.5} />
            <path d={path(expected)} fill="none" stroke="var(--counterfactual)" strokeWidth={2} strokeDasharray="6 4" strokeLinecap="round" />
            <path d={path(observed)} fill="none" stroke="var(--observed)" strokeWidth={2} strokeLinejoin="round" />
            {[
              { key: "observed", label: "Observed", color: "var(--observed)", dash: "" },
              { key: "expected", label: "Counterfactual", color: "var(--counterfactual)", dash: "3 2" },
            ].map((s) => (
              <g key={s.key} transform={`translate(${iw + 8},${endY[s.key]})`}>
                <line x1={0} x2={8} y1={0} y2={0} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} />
                <text className="end-label" x={12} dy="0.32em">
                  {s.label}
                </text>
              </g>
            ))}
            {hover != null && (
              <g pointerEvents="none">
                <line x1={xi(hover)} x2={xi(hover)} y1={0} y2={ih} stroke="var(--ink-3)" strokeDasharray="2 3" />
                {observed[hover] != null && <circle cx={xi(hover)} cy={y(observed[hover] as number)} r={4} fill="var(--observed)" stroke="var(--surface)" strokeWidth={2} />}
                {expected[hover] != null && <circle cx={xi(hover)} cy={y(expected[hover] as number)} r={4} fill="var(--counterfactual)" stroke="var(--surface)" strokeWidth={2} />}
              </g>
            )}
            <rect x={0} y={0} width={iw} height={ih} fill="transparent" onMouseMove={(e) => setHover(indexAt(svgPoint(e).x))} onMouseLeave={() => setHover(null)} />
          </g>
        </svg>
      )}
      {hover != null && (
        <Tooltip x={m.left + xi(hover)} y={m.top + 20} width={width}>
          <div className="tt-title">{fmtLong(dayToDate(start, hover))}</div>
          <div className="tt-row">
            <span className="tt-key" style={{ color: "var(--observed)" }} />
            <span>Observed</span>
            <span className="v">{fmtNum(observed[hover], 1)}</span>
          </div>
          <div className="tt-row">
            <span className="tt-key dashed" style={{ color: "var(--counterfactual)" }} />
            <span>Counterfactual</span>
            <span className="v">{fmtNum(expected[hover], 1)}</span>
          </div>
          {observed[hover] != null && expected[hover] != null && (
            <div className="tt-note">
              Gap {fmtPct((observed[hover] as number) / (expected[hover] as number) - 1)} · 7-day means, µg/m³
            </div>
          )}
        </Tooltip>
      )}
    </div>
  );
}
