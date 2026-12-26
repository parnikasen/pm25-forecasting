import { useMemo, useState } from "react";
import { scaleLinear, scalePoint } from "d3-scale";
import { line } from "d3-shape";
import { CityHeatmap } from "./CityHeatmap";
import { CATEGORIES, categoryOf, type Live, type LiveCity, type ModelCheck, parseDay } from "../lib/data";
import { TweenNumber } from "../lib/motion";
import { Chip, DataTable, SectionHead, Segmented, Tooltip, useSize } from "../lib/ui";

export const ADVICE = [
  "Clean air. A good day to be outside.",
  "Fine for most people. Very sensitive people may notice slight breathing discomfort.",
  "People with asthma, lung or heart conditions may feel discomfort.",
  "Many people may feel breathing discomfort if outside for long.",
  "Can cause breathing illness with long exposure. Limit time outdoors.",
  "Affects healthy people too. Stay indoors if you can.",
];

const RANGES = ["0–30", "30–60", "60–90", "90–120", "120–250", "250+"];

export const fmtDay = (s: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("en-GB", opts);

export function liveParts(live: Live, name: string) {
  const city = live.cities.find((c) => c.city === name) ?? live.cities.find((c) => c.city === "Kolkata") ?? live.cities[0];
  const today = city.days.find((d) => d.date === live.today);
  const tomorrow = city.days[city.days.length - 1];
  const latest = [...city.days].reverse().find((d) => d.actual != null && d.date <= live.today);
  return { city, today, tomorrow, latest };
}

export function TodayPanel({ live, name, onName }: { live: Live; name: string; onName: (n: string) => void }) {
  const { city, today, tomorrow, latest } = liveParts(live, name);
  const cat = categoryOf(tomorrow.predicted);
  const isToday = latest?.date === live.today;
  const when = latest ? (isToday ? "today" : fmtDay(latest.date, { weekday: "long", day: "numeric", month: "short" })) : "";
  const gap = latest?.actual != null ? latest.actual - latest.predicted : null;
  return (
    <div className="today-panel">
      <div className="today-top">
        <span className="live-badge">
          <span className="live-dot" />
          Live
        </span>
        <select value={city.city} onChange={(e) => onName(e.target.value)} aria-label="City">
          {[...live.cities].sort((a, b) => a.city.localeCompare(b.city)).map((c) => (
            <option key={c.city}>{c.city}</option>
          ))}
        </select>
      </div>
      {latest ? (
        <>
          <div className="today-pair">
            <div className="tile today-tile">
              <p className="tt-label">Predicted for {isToday ? "today" : "the latest day"}</p>
              <p className="tt-date">{fmtDay(latest.date)}</p>
              <p className="tt-num mono">{Math.round(latest.predicted)}</p>
              <Chip value={latest.predicted} />
            </div>
            <div className="tile today-tile">
              <p className="tt-label">{isToday && city.live_feed ? `Measured so far today` : `Measured at stations${latest.provisional ? " (partial day)" : ""}`}</p>
              <p className="tt-date">{fmtDay(latest.date)}</p>
              <p className="tt-num mono">{Math.round(latest.actual!)}</p>
              <Chip value={latest.actual!} />
            </div>
          </div>
          {gap != null && (
            <p className="today-gap">
              {isToday ? "So far today" : `On ${when}`}, the prediction was {Math.abs(Math.round(gap))} {gap > 0 ? "below" : "above"} what the monitors measured
              {categoryOf(latest.predicted) === categoryOf(latest.actual!) ? ", and in the right category." : ", in a different category."}
              {isToday && city.live_feed ? ` Today's figure is the average of the last 24 hours up to ${city.live_feed.updated.slice(11, 16)}, from ${city.live_feed.stations} official monitor${city.live_feed.stations > 1 ? "s" : ""} on the CPCB live feed, so it may still change.` : ""}
              {!isToday && today ? ` Today's forecast is ${Math.round(today.predicted)} (${CATEGORIES[categoryOf(today.predicted)].name}); its measurement arrives in a day or two.` : ""}
            </p>
          )}
        </>
      ) : (
        <p className="today-gap">No recent station readings for {city.city} yet.</p>
      )}
      <div className="tile tomorrow-tile" style={{ "--cat": `var(--cat-${cat})` } as React.CSSProperties}>
        <div>
          <p className="tt-label">Tomorrow's forecast</p>
          <p className="tt-date">{fmtDay(tomorrow.date, { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <div className="tomorrow-main">
          <span className="tt-big mono">
            <TweenNumber value={tomorrow.predicted} />
          </span>
          <Chip value={tomorrow.predicted} large />
        </div>
        <p className="tomorrow-advice">{ADVICE[cat]}</p>
        {tomorrow.based_on && (
          <p className="tomorrow-basis">
            Based on station readings up to {fmtDay(tomorrow.based_on, { day: "numeric", month: "short" })}, {tomorrow.days_ahead} day{(tomorrow.days_ahead ?? 1) > 1 ? "s" : ""} ahead, plus the weather forecast.
          </p>
        )}
      </div>
      <p className="today-unit">Numbers are fine dust and smoke (PM2.5) in micrograms per cubic metre of air, averaged over a day. Lower is better.</p>
    </div>
  );
}

export function TrackSection({ live, check, name, onName }: { live: Live; check: ModelCheck | null; name: string; onName: (n: string) => void }) {
  const { city } = liveParts(live, name);
  const [view, setView] = useState<"chart" | "table">("chart");
  const s = city.stats;
  const o = live.overall;
  const closer = (e: { model_error: number; same_as_yesterday_error: number }) => 1 - e.model_error / e.same_as_yesterday_error;
  return (
    <section className="section" id="track">
      <div className="wrap">
        <SectionHead kicker="Track record" title="How close were the predictions?">
          Every evening the model predicts the next day's air. Here are its predictions for the last two weeks in {city.city}, next to what India's official monitoring stations measured.
        </SectionHead>
        <div className="track-grid">
          <div className="card">
            <div className="card-head">
              <div>
                <p className="card-title">Predicted and measured, {city.city}</p>
                <p className="card-sub">PM2.5 per day, in µg/m³. Hover a day to compare.</p>
              </div>
              <div className="card-tools">
                <select value={city.city} onChange={(e) => onName(e.target.value)} aria-label="City">
                  {[...live.cities].sort((a, b) => a.city.localeCompare(b.city)).map((c) => (
                    <option key={c.city}>{c.city}</option>
                  ))}
                </select>
                <Segmented value={view} onChange={setView} label="View" options={[{ value: "chart", label: "Chart" }, { value: "table", label: "Table" }]} />
              </div>
            </div>
            <div className="legend">
              <span className="legend-item" style={{ color: "var(--ink)" }}>
                <span className="legend-line" />
                Measured at stations
              </span>
              <span className="legend-item">
                <span className="legend-dot" style={{ background: "var(--forecast)" }} />
                Predicted the evening before
              </span>
            </div>
            {view === "chart" ? (
              <TrackChart city={city} today={live.today} />
            ) : (
              <DataTable
                columns={["Day", "Predicted", "Measured", "Gap"]}
                rows={city.days.map((d) => [fmtDay(d.date), Math.round(d.predicted), d.actual == null ? "–" : Math.round(d.actual), d.actual == null ? "–" : Math.round(d.predicted - d.actual)])}
              />
            )}
          </div>
          <div className="track-stats">
            {s && (
              <>
                <div className="tile stat-tile">
                  <p className="tile-value mono">
                    {s.category_hits}
                    <span className="unit">of {s.days} days</span>
                  </p>
                  <p className="tile-label">the prediction landed in the right air-quality category in {city.city}</p>
                </div>
                <div className="tile stat-tile">
                  <p className="tile-value mono">
                    ±{Math.round(s.model_error)}
                    <span className="unit">µg/m³</span>
                  </p>
                  <p className="tile-label">typical gap between prediction and reality in {city.city}</p>
                </div>
                <div className="tile stat-tile">
                  <p className="tile-value mono">{Math.abs(Math.round(closer(s) * 100))}%</p>
                  <p className="tile-label">
                    {closer(s) >= 0 ? "closer" : "further off"} than simply guessing "tomorrow will be like today" in {city.city}
                    {closer(s) < 0 ? ". A plain guess did slightly better here these two weeks." : "."}
                  </p>
                </div>
              </>
            )}
            <p className="track-all">
              Across all {live.cities.length} cities: right category on <strong>{o.category_hits}</strong> of {o.days} city-days ({Math.round((o.category_hits / o.days) * 100)}%), and {Math.round(closer(o) * 100)}% closer than the "same as today" guess.
            </p>
          </div>
        </div>
        {check?.horizons && <UpdateCard live={live} check={check} />}
        <p className="source-note">
          Measurements are daily averages across up to 15 official monitors per city (Central Pollution Control Board and state boards, plus US Embassy monitors), collected through OpenAQ. They reach OpenAQ a day or two late, so today's value comes from the Central Pollution Control Board's live feed (the 24-hour average up to the latest hour, converted from the AQI scale back to µg/m³). Today's value and days with less than half their hours reported are marked as partial and left out of the scores. Smaller cities have only one or two monitors. Updated {new Date(live.generated).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST.
        </p>
      </div>
    </section>
  );
}

function TrackChart({ city, today }: { city: LiveCity; today: string }) {
  const [ref, width] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const h = 300;
  const pad = { l: 40, r: 70, t: 16, b: 30 };
  const w = Math.max(width, 320);
  const days = city.days;
  const x = scalePoint<string>().domain(days.map((d) => d.date)).range([pad.l, w - pad.r]);
  const top = Math.max(...days.flatMap((d) => [d.predicted, d.actual ?? 0])) * 1.12;
  const y = scaleLinear().domain([0, top]).range([h - pad.b, pad.t]).nice();
  const bands = CATEGORIES.map((c, i) => ({ i, lo: c.low, hi: Math.min(c.high, y.domain()[1]) })).filter((b) => b.lo < y.domain()[1]);
  const actualPath = useMemo(
    () => line<(typeof days)[number]>().defined((d) => d.actual != null).x((d) => x(d.date)!).y((d) => y(d.actual!))(days) ?? "",
    [days, x, y],
  );
  const predPath = line<(typeof days)[number]>().x((d) => x(d.date)!).y((d) => y(d.predicted))(days) ?? "";
  const last = days[days.length - 1];
  const step = x.step();
  const every = Math.max(2, Math.ceil(52 / step));
  const hd = hover == null ? null : days[hover];
  return (
    <div className="track-chart" ref={ref}>
      <svg width={w} height={h} role="img" aria-label={`Predicted and actual PM2.5 in ${city.city} over the last two weeks`} onMouseLeave={() => setHover(null)}>
        {bands.map((b) => (
          <g key={b.i}>
            <rect x={pad.l} width={w - pad.l - pad.r} y={y(b.hi)} height={y(b.lo) - y(b.hi)} fill={`var(--cat-${b.i})`} style={{ opacity: "var(--band-opacity)" }} />
            <text x={w - pad.r + 8} y={(y(b.hi) + y(b.lo)) / 2 + 4} className="band-label">
              {CATEGORIES[b.i].name}
            </text>
          </g>
        ))}
        {y.ticks(5).map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="axis-text">
              {t}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          ((days.length - 1 - i) % every === 0 && i < days.length - 1 - every) || d.date === today || d === last ? (
            <text key={d.date} x={x(d.date)! + (step < 40 && d.date === today ? 4 : step < 40 && d === last ? -4 : 0)} y={h - 8} textAnchor={step < 40 && d.date === today ? "end" : step < 40 && d === last ? "start" : "middle"} className={`axis-text${d.date === today || d === last ? " strong" : ""}`}>
              {d.date === today ? "Today" : d === last ? "Tmrw" : fmtDay(d.date, { day: "numeric", month: "short" })}
            </text>
          ) : null,
        )}
        <rect x={x(last.date)! - step / 2} y={pad.t} width={step / 2 + 8} height={h - pad.t - pad.b} fill="var(--forecast)" opacity={0.07} />
        <path d={actualPath} fill="none" stroke="var(--ink)" strokeWidth={2} className="draw" pathLength={1} key={`a-${city.city}`} />
        <path d={predPath} fill="none" stroke="var(--forecast)" strokeWidth={1.5} strokeDasharray="3 4" opacity={0.7} />
        {days.map((d) => (
          <circle key={d.date} cx={x(d.date)} cy={y(d.predicted)} r={d === last ? 6 : 4} fill="var(--forecast)" stroke="var(--surface)" strokeWidth={2} />
        ))}
        {days.map((d) =>
          d.actual != null && d.provisional ? <circle key={`t${d.date}`} cx={x(d.date)} cy={y(d.actual)} r={4.5} fill="var(--surface)" stroke="var(--ink)" strokeWidth={2} /> : null,
        )}
        <text x={x(last.date)} y={y(last.predicted) - 12} textAnchor="middle" className="spark-label">
          {Math.round(last.predicted)}
        </text>
        {hd && <line x1={x(hd.date)} x2={x(hd.date)} y1={pad.t} y2={h - pad.b} stroke="var(--axis)" strokeDasharray="2 3" />}
        {days.map((d, i) => (
          <rect key={`h${d.date}`} x={x(d.date)! - step / 2} y={0} width={step} height={h} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hd && (
        <Tooltip x={x(hd.date)!} y={Math.min(y(hd.predicted), y(hd.actual ?? hd.predicted)) - 20} width={w}>
          <p className="tt-title">{hd === last ? `Tomorrow, ${fmtDay(hd.date)}` : hd.date === today ? `Today, ${fmtDay(hd.date)}` : fmtDay(hd.date)}</p>
          <div className="tt-row">
            <span className="legend-dot" style={{ background: "var(--forecast)" }} />
            <span>Predicted</span>
            <span className="v">{Math.round(hd.predicted)}</span>
          </div>
          <div className="tt-row">
            <span className="tt-key" style={{ color: "var(--ink)" }} />
            <span>Measured{hd.provisional ? " (partial day)" : ""}</span>
            <span className="v">{hd.actual == null ? "–" : Math.round(hd.actual)}</span>
          </div>
          <p className="tt-note">{hd.actual == null ? "Not measured yet." : `Predicted ${CATEGORIES[categoryOf(hd.predicted)].name}, measured ${CATEGORIES[categoryOf(hd.actual)].name}.`}</p>
        </Tooltip>
      )}
    </div>
  );
}

export function IndiaSection({ live, name, onName }: { live: Live; name: string; onName: (n: string) => void }) {
  const tomorrow = live.cities[0].days[live.cities[0].days.length - 1].date;
  const max = Math.max(...live.cities.map((c) => c.days[c.days.length - 1].predicted));
  return (
    <section className="section" id="india">
      <div className="wrap">
        <SectionHead kicker="Across India" title={`Tomorrow in ${live.cities.length} cities`}>
          Forecasts for {fmtDay(tomorrow, { weekday: "long", day: "numeric", month: "long" })}, worst air first. Click a city to see its details above.
        </SectionHead>
        <div className="india-grid">
          <div className="card live-list">
            <ol>
              {live.cities.map((c) => {
                const v = c.days[c.days.length - 1].predicted;
                return (
                  <li key={c.city}>
                    <button
                      type="button"
                      className={c.city === name ? "on" : ""}
                      onClick={() => {
                        onName(c.city);
                        document.getElementById("top")?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      <span className="live-name">{c.city}</span>
                      <span className="live-bar">
                        <span style={{ width: `${(v / max) * 100}%`, background: `var(--cat-${categoryOf(v)})` }} />
                      </span>
                      <span className="mono live-val">{Math.round(v)}</span>
                      <Chip value={v} />
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="card scale-card">
            <p className="card-title">What the numbers mean</p>
            <p className="card-sub">India's official air-quality bands for PM2.5, averaged over a day.</p>
            <ul className="scale">
              {CATEGORIES.map((c, i) => (
                <li key={c.name}>
                  <span className="scale-swatch" style={{ background: `var(--cat-${i})`, color: `var(--cat-ink-${i})` }}>
                    {c.name}
                  </span>
                  <span className="scale-range mono">{RANGES[i]}</span>
                  <span className="scale-advice">{ADVICE[i]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export function RecentSection({ live, name, onName }: { live: Live; name: string; onName: (n: string) => void }) {
  const h = live.history;
  const cities = Object.entries(h.cities).map(([city, observed]) => ({ name: city, observed }));
  const n = cities[0].observed.length;
  const end = new Date(parseDay(h.start) + (n - 1) * 86400000).toISOString().slice(0, 10);
  return (
    <section className="section" id="recent">
      <div className="wrap">
        <SectionHead kicker="Recent months" title="The last three months across India">
          Each row is a city and each thin stripe is one day, from {fmtDay(h.start, { day: "numeric", month: "long" })} to {fmtDay(end, { day: "numeric", month: "long", year: "numeric" })}, coloured by how polluted the air was at the official monitoring stations (key below the chart). Grey means no station data that day. Watch the northern cities get worse as winter sets in. Hover for the value, click a city to see its forecast.
        </SectionHead>
        <div className="card">
          <CityHeatmap
            cities={cities}
            start={parseDay(h.start)}
            selected={name}
            label={`Daily PM2.5 category for ${cities.length} cities over the last three months`}
            clickHint="Click to see this city's forecast"
            onSelect={(c) => {
              onName(c);
              document.getElementById("top")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
        </div>
      </div>
    </section>
  );
}

function UpdateCard({ live, check }: { live: Live; check: ModelCheck }) {
  const max = Math.max(...check.horizons.map((h) => h.guess.error));
  return (
    <div className="card update-card">
      <div>
        <p className="card-title">How the model was checked</p>
        <p className="card-sub" style={{ maxWidth: 560 }}>
          The model re-learns from real station readings ({fmtDay(live.training.start, { month: "long", year: "numeric" })} to {fmtDay(live.training.end, { day: "numeric", month: "long" })}) each time it runs. Station data arrives a day or two late, so there are separate models for 1, 2 and 3 days ahead. To test them fairly, they were trained without the days from {fmtDay(check.start, { day: "numeric", month: "short" })} to {fmtDay(check.end, { day: "numeric", month: "short" })}, then compared with what the monitors measured in all {live.cities.length} cities. Shorter bars are better. The test used the weather that actually followed in place of a forecast, so live results may be slightly worse.
        </p>
      </div>
      <div className="update-bars">
        {check.horizons.map((h) => (
          <div key={h.days_ahead} className="update-group">
            <p className="update-label">
              {h.days_ahead} day{h.days_ahead > 1 ? "s" : ""} ahead
            </p>
            {[
              { label: "This model", r: h.model, color: "var(--forecast)" },
              { label: "\u201cSame as today\u201d guess", r: h.guess, color: "var(--ink-3)" },
            ].map((b) => (
              <div key={b.label} className="update-row2">
                <span className="update-name">{b.label}</span>
                <span className="live-bar update-bar">
                  <span style={{ width: `${(b.r.error / max) * 100}%`, background: b.color }} />
                </span>
                <span className="mono update-val">off by {b.r.error.toFixed(1)}</span>
                <span className="update-cat">{Math.round(b.r.right_category * 100)}% right category</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
