import { max, range as seq } from "d3-array";
import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";
import { useState } from "react";
import { CATEGORIES, type City, dayToDate, type Num } from "../lib/data";
import { Chip, fmtDayMonth, fmtLong, fmtMonth, fmtNum, resolveLabels, svgPoint, Tooltip, useSize } from "../lib/ui";

interface Props {
  city: City;
  day: number;
  start: number;
  span: number;
  onSelect: (i: number) => void;
}

const SERIES = [
  { key: "forecast", label: "Forecast", color: "var(--forecast)", dash: "" },
  { key: "observed", label: "Observed", color: "var(--observed)", dash: "" },
  { key: "persistence", label: "Persistence", color: "var(--persistence)", dash: "5 4" },
] as const;

export function windowFor(n: number, day: number, span: number) {
  const size = Math.min(span, n);
  let i1 = Math.min(n - 1, day + Math.round(size * 0.08));
  const i0 = Math.max(0, i1 - size + 1);
  i1 = Math.min(n - 1, i0 + size - 1);
  return [i0, i1] as const;
}

export function ForecastChart({ city, day, start, span, onSelect }: Props) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = city.observed.length;
  const [i0, i1] = windowFor(n, day, span);
  const height = 360;
  const m = { top: 10, right: 96, bottom: 28, left: 40 };
  const iw = Math.max(10, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const idx = seq(i0, i1 + 1);
  const values = idx.flatMap((i) => [city.observed[i], city.forecast[i], city.persistence[i]]).filter((v): v is number => v != null);
  const y = scaleLinear().domain([0, Math.max(60, (max(values) ?? 60) * 1.08)]).range([ih, 0]).nice();
  const top = y.domain()[1];
  const x = scaleUtc().domain([dayToDate(start, i0), dayToDate(start, i1)]).range([0, iw]);
  const xi = (i: number) => x(dayToDate(start, i));
  const path = (arr: Num[]) => line<number>().defined((i) => arr[i] != null).x(xi).y((i) => y(arr[i] as number))(idx) ?? "";
  const ticks = x.ticks(Math.max(2, Math.floor(iw / 95)));
  const fmtTick = i1 - i0 <= 100 ? fmtDayMonth : fmtMonth;
  const lastValue = (arr: Num[]) => {
    for (let i = i1; i >= i0; i--) if (arr[i] != null) return arr[i] as number;
    return null;
  };
  const ends = SERIES.map((s) => ({ key: s.key, value: lastValue(city[s.key]) })).filter((e) => e.value != null);
  const endY = resolveLabels(ends.map((e) => ({ key: e.key, y: y(e.value as number) })), 15, 6, ih - 4);

  const indexAt = (px: number) => Math.max(i0, Math.min(i1, Math.round(i0 + ((px - m.left) / iw) * (i1 - i0))));
  const h = hover;

  return (
    <div className="chart" ref={ref}>
      <div className="legend" aria-hidden="true">
        {SERIES.map((s) => (
          <span key={s.key} className="legend-item" style={{ color: s.color }}>
            <span className={`legend-line${s.dash ? " dashed" : ""}`} />
            <span style={{ color: "var(--ink-2)" }}>{s.label}</span>
          </span>
        ))}
      </div>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`PM2.5 forecast, observed and persistence for ${city.name}`}>
          <g transform={`translate(${m.left},${m.top})`}>
            {CATEGORIES.filter((c) => c.low < top).map((c, k) => {
              const y0 = y(Math.min(c.high, top));
              const y1 = y(c.low);
              return (
                <g key={c.name}>
                  <rect x={0} y={y0} width={iw} height={y1 - y0} fill={`var(--cat-${k})`} style={{ opacity: "var(--band-opacity)" }} />
                  {y1 - y0 > 16 && (
                    <text className="band-label" x={6} y={y0 + 13}>
                      {c.name}
                    </text>
                  )}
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
            {ticks.map((t) => (
              <text key={+t} className="axis-text" x={x(t)} y={ih + 18} textAnchor="middle">
                {fmtTick(t)}
              </text>
            ))}
            {SERIES.map((s) => (
              <path key={`${s.key}-${city.name}-${span}`} className={s.dash ? undefined : "draw"} pathLength={s.dash ? undefined : 1} d={path(city[s.key])} fill="none" stroke={s.color} strokeWidth={s.key === "persistence" ? 1.6 : 2} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {day >= i0 && day <= i1 && (
              <g className="glide" style={{ transform: `translateX(${xi(day)}px)` }}>
                <line x1={0} x2={0} y1={0} y2={ih} stroke="var(--accent)" strokeWidth={1.5} />
                <rect x={-26} y={-2} width={52} height={16} rx={8} fill="var(--accent)" />
                <text x={0} y={9.5} textAnchor="middle" className="marker-text">
                  {fmtDayMonth(dayToDate(start, day))}
                </text>
                {city.forecast[day] != null && <circle className="glide" r={5.5} fill="var(--forecast)" stroke="var(--surface)" strokeWidth={2} style={{ transform: `translateY(${y(city.forecast[day] as number)}px)` }} />}
                {city.observed[day] != null && <circle className="glide" r={4.5} fill="var(--observed)" stroke="var(--surface)" strokeWidth={2} style={{ transform: `translateY(${y(city.observed[day] as number)}px)` }} />}
                {city.forecast[day] != null && <circle className="ping" r={5.5} fill="none" stroke="var(--forecast)" strokeWidth={2} key={day} style={{ transform: `translateY(${y(city.forecast[day] as number)}px)` }} />}
              </g>
            )}
            {ends.map((e) => {
              const s = SERIES.find((v) => v.key === e.key)!;
              return (
                <g key={e.key} transform={`translate(${iw + 8},${endY[e.key]})`}>
                  <line x1={0} x2={8} y1={0} y2={0} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash ? "3 2" : ""} />
                  <text className="end-label" x={12} dy="0.32em">
                    {s.label}
                  </text>
                </g>
              );
            })}
            {h != null && (
              <g pointerEvents="none">
                <line x1={xi(h)} x2={xi(h)} y1={0} y2={ih} stroke="var(--ink-3)" strokeDasharray="2 3" />
                {SERIES.map((s) => {
                  const v = city[s.key][h];
                  return v == null ? null : <circle key={s.key} cx={xi(h)} cy={y(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />;
                })}
              </g>
            )}
            <rect
              x={0}
              y={0}
              width={iw}
              height={ih}
              fill="transparent"
              style={{ cursor: "pointer" }}
              onMouseMove={(e) => setHover(indexAt(svgPoint(e).x))}
              onMouseLeave={() => setHover(null)}
              onClick={(e) => onSelect(indexAt(svgPoint(e).x))}
            />
          </g>
        </svg>
      )}
      {h != null && (
        <Tooltip x={m.left + xi(h)} y={m.top + 24} width={width}>
          <div className="tt-title">{fmtLong(dayToDate(start, h))}</div>
          {SERIES.map((s) => {
            const v = city[s.key][h];
            return (
              <div key={s.key} className="tt-row">
                <span className={`tt-key${s.dash ? " dashed" : ""}`} style={{ color: s.color }} />
                <span>{s.label}</span>
                <span className="v">{fmtNum(v)}</span>
              </div>
            );
          })}
          {city.forecast[h] != null && (
            <div className="tt-note">
              Forecast category <Chip value={city.forecast[h] as number} />
            </div>
          )}
          <div className="tt-note">Click to select this day</div>
        </Tooltip>
      )}
    </div>
  );
}
