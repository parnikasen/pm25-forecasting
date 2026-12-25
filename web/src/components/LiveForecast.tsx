import { useEffect, useMemo, useState } from "react";
import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";
import { categoryOf } from "../lib/data";
import { TweenNumber } from "../lib/motion";
import { Chip, SectionHead, useSize } from "../lib/ui";

type LiveCity = { city: string; origin: string; date: string; forecast: number; cams: number | null; today: number; history: { date: string; pm25: number }[] };
type Live = { generated: string; origin: string; cities: LiveCity[] };

const day = (s: string) => new Date(`${s}T00:00:00`);
const fmtDay = (s: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => day(s).toLocaleDateString("en-GB", opts);

export function LiveForecast() {
  const [live, setLive] = useState<Live | null>(null);
  const [name, setName] = useState("Kolkata");

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/live.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setLive)
      .catch(() => setLive(null));
  }, []);

  if (!live || live.cities.length === 0) return null;
  const city = live.cities.find((c) => c.city === name) ?? live.cities[0];
  const max = Math.max(...live.cities.map((c) => c.forecast));
  const updated = new Date(live.generated).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

  return (
    <section className="section live" id="live">
      <div className="wrap">
        <SectionHead num="00" kicker="Live" title={`Forecast for ${fmtDay(city.date, { weekday: "long", day: "numeric", month: "long" })}`}>
          The same model, trained on 2015–2020 station data, run on the latest readings and tomorrow's weather. Inputs come from the CAMS atmospheric model through Open-Meteo, not ground stations, so treat these as indicative. Updated {updated} IST.
        </SectionHead>
        <div className="live-grid">
          <div className="card live-card">
            <div className="live-top">
              <span className="live-badge">
                <span className="live-dot" />
                Live
              </span>
              <select value={city.city} onChange={(e) => setName(e.target.value)} aria-label="City">
                {[...live.cities].sort((a, b) => a.city.localeCompare(b.city)).map((c) => (
                  <option key={c.city}>{c.city}</option>
                ))}
              </select>
            </div>
            <div className="live-main">
              <span className="big-num mono">
                <TweenNumber value={city.forecast} />
              </span>
              <span className="unit">µg/m³ PM2.5</span>
              <Chip value={city.forecast} large />
            </div>
            <Spark city={city} />
            <dl className="live-facts">
              <div>
                <dt>Latest full day, {fmtDay(city.origin)}</dt>
                <dd className="mono">{city.today.toFixed(0)}</dd>
              </div>
              <div>
                <dt>CAMS's own forecast</dt>
                <dd className="mono">{city.cams == null ? "–" : city.cams.toFixed(0)}</dd>
              </div>
            </dl>
          </div>
          <div className="card live-list">
            <p className="muted small" style={{ margin: "0 0 10px" }}>
              All 17 cities, {fmtDay(city.date)}, worst first
            </p>
            <ol>
              {live.cities.map((c) => {
                const i = categoryOf(c.forecast);
                return (
                  <li key={c.city}>
                    <button type="button" className={c.city === city.city ? "on" : ""} onClick={() => setName(c.city)}>
                      <span className="live-name">{c.city}</span>
                      <span className="live-bar">
                        <span style={{ width: `${(c.forecast / max) * 100}%`, background: `var(--cat-${i})` }} />
                      </span>
                      <span className="mono live-val">{c.forecast.toFixed(0)}</span>
                      <Chip value={c.forecast} />
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

function Spark({ city }: { city: LiveCity }) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const h = 120;
  const pad = { l: 6, r: 44, t: 14, b: 22 };
  const points = useMemo(() => [...city.history.map((d) => ({ date: d.date, v: d.pm25, f: false })), { date: city.date, v: city.forecast, f: true }], [city]);
  const w = Math.max(width, 200);
  const x = scaleLinear().domain([0, points.length - 1]).range([pad.l, w - pad.r]);
  const y = scaleLinear().domain([0, Math.max(...points.map((p) => p.v)) * 1.15]).range([h - pad.b, pad.t]);
  const hist = line<(typeof points)[number]>().x((_, i) => x(i)).y((p) => y(p.v))(points.slice(0, -1)) ?? "";
  const n = points.length - 1;
  const active = hover == null ? n : hover;
  const p = points[active];

  return (
    <div className="live-spark" ref={ref}>
      <svg width={w} height={h} role="img" aria-label={`PM2.5 over the last ${n} days and the forecast`} onMouseLeave={() => setHover(null)}>
        <path d={hist} fill="none" stroke="var(--ink)" strokeWidth={2} strokeLinejoin="round" />
        <path d={`M${x(n - 1)},${y(points[n - 1].v)}L${x(n)},${y(points[n].v)}`} stroke="var(--forecast)" strokeWidth={2} strokeDasharray="4 4" />
        <circle cx={x(n)} cy={y(points[n].v)} r={9} fill="var(--forecast)" opacity={0.18} className="ping-soft" />
        <circle cx={x(n)} cy={y(points[n].v)} r={5} fill="var(--forecast)" stroke="var(--surface)" strokeWidth={2} />
        <text x={x(n) + 10} y={y(points[n].v) + 4} className="spark-label">
          {fmtDay(city.date)}
        </text>
        {hover != null && <circle cx={x(active)} cy={y(p.v)} r={4} fill={p.f ? "var(--forecast)" : "var(--ink)"} stroke="var(--surface)" strokeWidth={2} />}
        {points.map((pt, i) => (
          <rect key={pt.date} x={x(i) - (w - pad.l - pad.r) / n / 2} y={0} width={(w - pad.l - pad.r) / n} height={h} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
        <text x={pad.l} y={h - 4} className="spark-axis">
          {fmtDay(points[0].date)}
        </text>
      </svg>
      <p className="spark-read small">
        <span className="mono">{p.v.toFixed(0)}</span> µg/m³ on {fmtDay(p.date)} {p.f ? "· forecast" : "· CAMS daily mean"}
      </p>
    </div>
  );
}
