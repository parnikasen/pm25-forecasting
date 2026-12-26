import { useId, useMemo, useState } from "react";
import { useInView } from "../lib/motion";
import { CATEGORIES, categoryOf, dayToDate, mean, type Num, numbers } from "../lib/data";
import { Chip, fmtLong, fmtMonth, fmtNum, svgPoint, Tooltip, useSize } from "../lib/ui";

interface Props {
  cities: { name: string; observed: Num[] }[];
  day?: number;
  start: number;
  selected: string;
  lockdownIndex?: number;
  label: string;
  clickHint: string;
  onSelect: (city: string, day: number) => void;
}

export function CityHeatmap({ cities, day, start, selected, lockdownIndex, label, clickHint, onSelect }: Props) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const [viewRef, inView] = useInView<HTMLDivElement>(0.25);
  const clipId = useId().replace(/:/g, "");
  const rows = useMemo(() => [...cities].sort((a, b) => mean(numbers(b.observed)) - mean(numbers(a.observed))), [cities]);
  const n = rows[0].observed.length;
  const labelW = 156;
  const rowH = 20;
  const gap = 2;
  const top = 28;
  const iw = Math.max(10, width - labelW - 4);
  const cw = iw / n;
  const height = top + rows.length * (rowH + gap) + 4;
  const rowY = (r: number) => top + r * (rowH + gap);
  const colX = (c: number) => labelW + c * cw;

  const cells = useMemo(
    () =>
      rows.map((city, r) => (
        <g key={city.name}>
          {city.observed.map((v, c) => (
            <rect key={c} x={colX(c)} y={rowY(r)} width={cw + 0.4} height={rowH} fill={v == null ? "var(--surface-2)" : `var(--cat-${categoryOf(v)})`} />
          ))}
        </g>
      )),
    [rows, cw],
  );

  const months = useMemo(() => {
    const out: number[] = [];
    for (let c = 0; c < n; c++) if (dayToDate(start, c).getUTCDate() === 1) out.push(c);
    return out;
  }, [n, start]);

  const locate = (e: React.MouseEvent<SVGElement>) => {
    const p = svgPoint(e);
    const c = Math.floor((p.x - labelW) / cw);
    const r = Math.floor((p.y - top) / (rowH + gap));
    return c >= 0 && c < n && r >= 0 && r < rows.length ? { r, c } : null;
  };

  const hv = hover ? rows[hover.r].observed[hover.c] : null;

  return (
    <div className="chart" ref={(el) => { (ref as React.MutableRefObject<HTMLDivElement | null>).current = el; (viewRef as React.MutableRefObject<HTMLDivElement | null>).current = el; }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label}>
          {months.map((c) => (
            <g key={c}>
              <line x1={colX(c)} x2={colX(c)} y1={top - 8} y2={top - 2} stroke="var(--axis)" />
              <text className="axis-text" x={colX(c) + 3} y={top - 10}>
                {fmtMonth(dayToDate(start, c))}
              </text>
            </g>
          ))}
          <defs>
            <clipPath id={clipId}>
              <rect x={labelW} y={0} height={height} className="sweep slow" style={{ width: inView ? iw + 4 : 0 }} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>{cells}</g>
          {rows.map((city, r) => (
            <g key={city.name} style={{ cursor: "pointer" }} onClick={() => onSelect(city.name, day ?? n - 1)}>
              {city.name === selected && <rect x={0} y={rowY(r)} width={3} height={rowH} rx={1.5} fill="var(--accent)" />}
              <text className={`row-label${city.name === selected ? " selected" : ""}`} x={10} y={rowY(r) + rowH / 2} dy="0.34em">
                {city.name}
              </text>
            </g>
          ))}
          {lockdownIndex != null && <line x1={colX(lockdownIndex)} x2={colX(lockdownIndex)} y1={top - 2} y2={height - 4} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="3 3" />}
          {day != null && <line x1={colX(day) + cw / 2} x2={colX(day) + cw / 2} y1={top - 4} y2={height - 2} stroke="var(--accent)" strokeWidth={2} />}
          {hover && <rect x={colX(hover.c) - 1} y={rowY(hover.r) - 1} width={cw + 2} height={rowH + 2} fill="none" stroke="var(--ink)" strokeWidth={1.5} pointerEvents="none" />}
          <rect
            x={labelW}
            y={top}
            width={iw}
            height={height - top}
            fill="transparent"
            style={{ cursor: "pointer" }}
            onMouseMove={(e) => setHover(locate(e))}
            onMouseLeave={() => setHover(null)}
            onClick={(e) => {
              const hit = locate(e);
              if (hit) onSelect(rows[hit.r].name, hit.c);
            }}
          />
        </svg>
      )}
      {hover && (
        <Tooltip x={colX(hover.c)} y={rowY(hover.r) + rowH + 6} width={width}>
          <div className="tt-title">{rows[hover.r].name}</div>
          <div className="muted">{fmtLong(dayToDate(start, hover.c))}</div>
          <div className="tt-note" style={{ color: "var(--ink)", fontSize: 13 }}>
            PM2.5 <strong>{fmtNum(hv)}</strong> µg/m³ {hv != null && <Chip value={hv} />}
          </div>
          <div className="tt-note">{clickHint}</div>
        </Tooltip>
      )}
      <div className="legend" style={{ marginTop: 14 }}>
        {CATEGORIES.map((c, k) => (
          <span key={c.name} className="legend-item">
            <span className="legend-swatch" style={{ background: `var(--cat-${k})` }} />
            {c.name} <span style={{ color: "var(--ink-3)" }}>{c.high === Infinity ? `> ${c.low}` : `${c.low === 0 ? 0 : c.low + 1}–${c.high}`}</span>
          </span>
        ))}
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }} />
          No data
        </span>
        {lockdownIndex != null && (
          <span className="legend-item">
            <span className="legend-line dashed" style={{ color: "var(--ink)" }} />
            Lockdown begins
          </span>
        )}
        {day != null && (
          <span className="legend-item">
            <span className="legend-line" style={{ color: "var(--accent)" }} />
            Selected day
          </span>
        )}
      </div>
    </div>
  );
}
