import { CATEGORIES, categoryOf } from "../lib/data";
import { useTween } from "../lib/motion";

const MAX = 300;
const CX = 120;
const CY = 118;
const R = 98;
const SW = 18;

const angle = (v: number) => Math.PI + (Math.max(0, Math.min(MAX, v)) / MAX) * Math.PI;
const point = (a: number, r: number) => [CX + r * Math.cos(a), CY + r * Math.sin(a)] as const;

function arc(a0: number, a1: number, r: number) {
  const [x0, y0] = point(a0, r);
  const [x1, y1] = point(a1, r);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 0 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

export function Gauge({ value, label }: { value: number | null; label: string }) {
  const v = useTween(value ?? 0, 900);
  const a = angle(v);
  const [nx, ny] = point(a, R - 30);
  const active = value == null ? -1 : categoryOf(value);
  return (
    <svg className="gauge" viewBox="0 0 240 140" role="img" aria-label={label}>
      {CATEGORIES.map((c, k) => {
        if (c.low >= MAX) return null;
        const a0 = angle(c.low) + (k === 0 ? 0 : 0.014);
        const a1 = angle(Math.min(c.high, MAX)) - 0.014;
        return <path key={c.name} d={arc(a0, a1, R)} fill="none" stroke={`var(--cat-${k})`} strokeWidth={SW} opacity={active === -1 || active === k ? 1 : 0.35} style={{ transition: "opacity 0.4s" }} />;
      })}
      <path d={arc(Math.PI, a, R - SW / 2 - 8)} fill="none" stroke="var(--ink)" strokeWidth={2} strokeLinecap="round" opacity={0.18} />
      <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="var(--ink)" strokeWidth={3} strokeLinecap="round" />
      <circle cx={CX} cy={CY} r={7} fill="var(--ink)" />
      <circle cx={CX} cy={CY} r={2.5} fill="var(--surface)" />
      <text x={CX - R} y={CY + 18} textAnchor="middle" className="gauge-tick">
        0
      </text>
      <text x={CX + R} y={CY + 18} textAnchor="middle" className="gauge-tick">
        300+
      </text>
    </svg>
  );
}
