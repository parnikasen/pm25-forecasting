import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { CATEGORIES, categoryOf, type Num } from "./data";

const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

export const fmtDate = (d: Date) => shortDate.format(d);
export const fmtLong = (d: Date) => longDate.format(d);
export const fmtDayMonth = (d: Date) => dayMonth.format(d);
export const fmtMonth = (d: Date) => (d.getUTCMonth() === 0 ? `${month.format(d)} ${d.getUTCFullYear()}` : month.format(d));
export const fmtNum = (v: Num | undefined, digits = 0) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(digits));
const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
export const fmtSigned = (v: number, digits = 0) => `${sign(Number(v.toFixed(digits)))}${Math.abs(v).toFixed(digits)}`;
export const fmtPct = (v: number, digits = 0) => `${sign(Number((v * 100).toFixed(digits)))}${Math.abs(v * 100).toFixed(digits)}%`;

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Chip({ value, large }: { value: number; large?: boolean }) {
  const i = categoryOf(value);
  return (
    <span className={`chip${large ? " large" : ""}`} style={{ background: `var(--cat-${i})`, color: `var(--cat-ink-${i})` }}>
      {CATEGORIES[i].name}
    </span>
  );
}

export function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const w = 232;
  const left = x + 18 + w > width ? Math.max(0, x - 18 - w) : x + 18;
  return (
    <div className="tooltip" style={{ left, top: Math.max(0, y) }} role="status">
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function DataTable({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SectionHead({ id, num, kicker, title, children }: { id?: string; num?: string; kicker: string; title: string; children?: ReactNode }) {
  return (
    <div className="section-head" id={id}>
      {num && (
        <span className="section-num" aria-hidden="true">
          {num}
        </span>
      )}
      <div>
        <p className="kicker">{kicker}</p>
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}

export function resolveLabels(items: { key: string; y: number }[], gap: number, min: number, max: number) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + gap);
  const overflow = sorted.length ? sorted[sorted.length - 1].y - max : 0;
  if (overflow > 0) sorted.forEach((s) => (s.y -= overflow));
  for (let i = sorted.length - 2; i >= 0; i--) sorted[i].y = Math.min(sorted[i].y, sorted[i + 1].y - gap);
  sorted.forEach((s) => (s.y = Math.max(min, s.y)));
  return Object.fromEntries(sorted.map((s) => [s.key, s.y]));
}

export function svgPoint(e: React.MouseEvent<SVGElement>) {
  const svg = (e.currentTarget as SVGElement).ownerSVGElement ?? (e.currentTarget as SVGSVGElement);
  const rect = svg.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}
