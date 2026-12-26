import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { DotRows } from "./components/DotRows";
import { Gauge } from "./components/Gauge";
import { SmogField } from "./components/SmogField";
import { Ticker } from "./components/Ticker";
import { ForecastChart, windowFor } from "./components/ForecastChart";
import { IndiaSection, liveParts, RecentSection, TodayPanel, TrackSection } from "./components/Live";
import { LockdownChart } from "./components/LockdownChart";
import { RoadChart } from "./components/RoadChart";
import { categoryOf, type City, dayToDate, indexOf, loadAll, type Loaded, LOCKDOWN_DATE, median, parseDay, type Period, type Pollutant, REPO } from "./lib/data";
import { CountUp, Magnetic, Tilt, TweenNumber, useAutoReveal, useReducedMotion, useScrollProgress, useSpotlight } from "./lib/motion";
import { Chip, DataTable, fmtDate, fmtLong, fmtMonth, fmtNum, fmtPct, fmtSigned, SectionHead, Segmented } from "./lib/ui";

type Theme = "light" | "dark";

function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  return [theme, setTheme];
}

export default function App() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadAll().then(setData).catch((e) => setError(String(e)));
  }, []);
  if (error) return <div className="loading">Could not load the forecast data: {error}</div>;
  if (!data) return <div className="loading">Loading forecasts…</div>;
  return <Dashboard {...data} />;
}

function Dashboard({ forecasts, lockdown, live, check }: Loaded) {
  const start = parseDay(forecasts.dates.start);
  const n = forecasts.cities[0].observed.length;
  const [theme, setTheme] = useTheme();
  const [cityName, setCityName] = useState("Kolkata");
  const [day, setDay] = useState(() => indexOf(start, "2019-12-15"));
  const [playing, setPlaying] = useState(false);
  const city = forecasts.cities.find((c) => c.name === cityName) ?? forecasts.cities[0];
  const lockdownIndex = indexOf(start, LOCKDOWN_DATE);
  const reduced = useReducedMotion();
  const progress = useScrollProgress();
  useSpotlight();
  useAutoReveal(".section .card, .step, .section-head");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, select, textarea, button")) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const stepBy = (e.shiftKey ? 7 : 1) * (e.key === "ArrowRight" ? 1 : -1);
        setPlaying(false);
        setDay((d) => Math.max(0, Math.min(n - 1, d + stepBy)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setDay((d) => {
        if (d >= n - 1) {
          setPlaying(false);
          return d;
        }
        return d + 1;
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [playing, n]);

  const togglePlay = () => {
    if (!playing && day >= n - 1) setDay(0);
    setPlaying((p) => !p);
  };

  return (
    <>
      <Header theme={theme} onTheme={setTheme} progress={progress} />
      <main>
        <Hero live={live} name={cityName} onName={setCityName} city={city} day={day} start={start} reduced={reduced} />
        {live && (
          <>
            <Ticker items={live.cities.map((c) => ({ name: c.city, value: c.days[c.days.length - 1].predicted }))} onSelect={setCityName} label="Tomorrow's forecast" />
            <TrackSection live={live} check={check} name={cityName} onName={setCityName} />
            <IndiaSection live={live} name={cityName} onName={setCityName} />
            <RecentSection live={live} name={cityName} onName={setCityName} />
          </>
        )}
        <ScienceIntro forecasts={forecasts.cities} lockdown={lockdown.effects} />
        <ContextBar
          cities={forecasts.cities.map((c) => c.name).sort((a, b) => (a === "Kolkata" ? -1 : b === "Kolkata" ? 1 : a.localeCompare(b)))}
          city={cityName}
          onCity={setCityName}
          day={day}
          n={n}
          start={start}
          lockdownIndex={lockdownIndex}
          onDay={(d) => {
            setPlaying(false);
            setDay(d);
          }}
          playing={playing}
          onPlay={togglePlay}
        />
        <ForecastSection city={city} day={day} start={start} onDay={setDay} />
        <AccuracySection cities={forecasts.cities} selected={cityName} onSelect={setCityName} />
        <LockdownSection data={lockdown} selected={cityName} onSelect={setCityName} />
        <MethodSection />
      </main>
      <Footer />
    </>
  );
}

function Header({ theme, onTheme, progress }: { theme: Theme; onTheme: (t: Theme) => void; progress: number }) {
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      flushSync(() => onTheme(next));
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      apply();
      return;
    }
    const x = e.clientX;
    const y = e.clientY;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    doc.startViewTransition(apply).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" },
      );
    });
  };
  return (
    <header className="header">
      <div className="progress" style={{ transform: `scaleX(${progress})` }} />
      <div className="wrap header-inner">
        <a className="brand" href="#top">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="15" fill="var(--cat-2)" />
            <circle cx="16" cy="16" r="9.5" fill="var(--cat-1)" />
            <circle cx="16" cy="16" r="4.5" fill="var(--cat-0)" />
          </svg>
          <span>
            Kolkata <em>Air</em> Forecast
          </span>
        </a>
        <nav className="nav" aria-label="Sections">
          <a href="#top">Today</a>
          <a href="#track">Track record</a>
          <a href="#india">Across India</a>
          <a href="#science">Behind the scenes</a>
          <a href="#lockdown">Lockdown</a>
          <a href="#method">Method</a>
        </nav>
        <button className="icon-btn theme-btn" type="button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} onClick={toggle}>
          {theme === "dark" ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4.5" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}

interface HeroProps {
  live: Loaded["live"];
  name: string;
  onName: (n: string) => void;
  city: City;
  day: number;
  start: number;
  reduced: boolean;
}

function Hero({ live, name, onName, city, day, start, reduced }: HeroProps) {
  const parts = live ? liveParts(live, name) : null;
  const pm = parts ? parts.latest?.actual ?? parts.tomorrow.predicted : city.observed[day] ?? city.forecast[day];
  const smog = pm == null ? 0.3 : Math.max(0.04, Math.min(0.92, pm / 190));
  return (
    <section className="hero" id="top">
      <div className="sky sky-clean" />
      <div className="sky sky-smog" style={{ opacity: smog }} />
      <SmogField pm={pm} reduced={reduced} />
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow rise" style={{ "--d": "0ms" } as React.CSSProperties}>
            Air pollution forecast · Kolkata and 16 other Indian cities
          </p>
          <h1>
            <span className="rise" style={{ "--d": "90ms" } as React.CSSProperties}>
              Tomorrow's air,
            </span>
            <span className="rise display grad" style={{ "--d": "200ms" } as React.CSSProperties}>
              forecast tonight.
            </span>
          </h1>
          <p className="lede rise" style={{ "--d": "320ms" } as React.CSSProperties}>
            A machine-learning model that predicts how much fine dust and smoke will be in the air tomorrow. This is the kind of pollution, called PM2.5, that does the most harm to lungs and hearts. Here is what it predicted for the latest day, what the monitors actually measured, and what it expects tomorrow.
          </p>
          <div className="hero-actions rise" style={{ "--d": "430ms" } as React.CSSProperties}>
            <Magnetic>
              <a className="btn primary" href="#track">
                See how accurate it is <span aria-hidden="true">→</span>
              </a>
            </Magnetic>
            <Magnetic>
              <a className="btn" href="#method">
                How it works
              </a>
            </Magnetic>
          </div>
          <p className="hero-hint rise" style={{ "--d": "560ms" } as React.CSSProperties}>
            The haze behind this text follows the latest measured pollution in {parts ? parts.city.city : city.name}. Move your cursor to clear it, or click for a gust.
          </p>
        </div>
        {live ? (
          <div className="rise" style={{ "--d": "250ms" } as React.CSSProperties}>
            <TodayPanel live={live} name={name} onName={onName} />
          </div>
        ) : (
          <div className="air-pill rise">
            <span className="pulse" style={{ background: pm == null ? "var(--ink-3)" : `var(--cat-${categoryOf(pm)})` }} />
            <span>
              Air over <strong>{city.name}</strong> · {fmtDate(dayToDate(start, day))} · <strong className="mono">{fmtNum(pm)}</strong> µg/m³ {pm != null && <Chip value={pm} />}
            </span>
          </div>
        )}
      </div>
      <a className="scroll-cue" href="#track" aria-label="Scroll to the track record">
        <span />
      </a>
    </section>
  );
}

function ScienceIntro({ forecasts, lockdown }: { forecasts: City[]; lockdown: Loaded["lockdown"]["effects"] }) {
  const kolkata = forecasts.find((c) => c.name === "Kolkata")!;
  const winter = kolkata.accuracy.winter;
  const wins = forecasts.filter((c) => c.accuracy.winter.model < c.accuracy.winter.persistence).length;
  const no2 = lockdown.find((e) => e.city === "Kolkata" && e.pollutant === "NO2");
  const gain = 1 - winter.model / winter.persistence;
  const tiles = [
    { value: <CountUp value={gain * 100} format={(v) => `${Math.round(v)}%`} />, label: `smaller errors than the "tomorrow will be like today" guess, in Kolkata over the 2019–20 winter` },
    {
      value: (
        <>
          <CountUp value={wins} format={(v) => String(Math.round(v))} />
          <span className="unit">of {forecasts.length}</span>
        </>
      ),
      label: "cities where it beat that guess over the same winter",
    },
    {
      value: (
        <>
          <CountUp value={Math.abs(winter.bias)} format={(v) => v.toFixed(1)} />
          <span className="unit">µg/m³</span>
        </>
      ),
      label: "average lean too low in Kolkata, so it neither over- nor under-warns. A Kolkata-only model leaned 10 too high.",
    },
    { value: no2 ? <CountUp value={no2.lockdown} format={(v) => fmtPct(v)} /> : "–", label: "traffic pollution (NO₂) in Kolkata during the 2020 lockdown, compared with what the weather alone would have given" },
  ];
  return (
    <section className="section science" id="science">
      <div className="wrap">
        <div className="science-head">
          <p className="eyebrow">Behind the scenes</p>
          <h2>
            How the model was built <span className="display">and tested</span>
          </h2>
          <p className="lede">
            Everything below is about how the model was built and checked, not about today's air. Why 2019–20? The model learned from India's official ground-station records, and the public dataset of those records runs from 2015 to July 2020. So the model's exam was the last year of that data: it was shown 2015 to mid-2019, then asked to forecast July 2019 to July 2020 one day at a time, and its answers were compared with what the stations measured. The sections below show that exam in detail and use some technical terms. The live forecast at the top uses the same method, retrained on every run with station readings up to the latest day, so it keeps up with how cities have changed.
          </p>
        </div>
        <div className="tiles science-tiles">
          {tiles.map((t, i) => (
            <Tilt key={i}>
              <div className="tile">
                <div className="tile-value mono">{t.value}</div>
                <div className="tile-label">{t.label}</div>
              </div>
            </Tilt>
          ))}
        </div>
      </div>
    </section>
  );
}

interface BarProps {
  cities: string[];
  city: string;
  onCity: (c: string) => void;
  day: number;
  n: number;
  start: number;
  lockdownIndex: number;
  onDay: (d: number) => void;
  playing: boolean;
  onPlay: () => void;
}

function ContextBar({ cities, city, onCity, day, n, start, lockdownIndex, onDay, playing, onPlay }: BarProps) {
  return (
    <div className="context-bar">
      <div className="wrap context-inner">
        <label className="field">
          <span>City</span>
          <select value={city} onChange={(e) => onCity(e.target.value)}>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <div className="scrubber">
          <button className="icon-btn" type="button" aria-label="Previous day" onClick={() => onDay(Math.max(0, day - 1))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <button className="icon-btn play" type="button" aria-label={playing ? "Pause replay" : "Play replay"} onClick={onPlay}>
            {playing ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="5" y="4" width="5" height="16" rx="1.5" />
                <rect x="14" y="4" width="5" height="16" rx="1.5" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
              </svg>
            )}
          </button>
          <button className="icon-btn" type="button" aria-label="Next day" onClick={() => onDay(Math.min(n - 1, day + 1))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
          <div className="scrub-track">
            <input type="range" min={0} max={n - 1} value={day} onChange={(e) => onDay(Number(e.target.value))} aria-label="Forecast date" aria-valuetext={fmtDate(dayToDate(start, day))} />
            <div className="scrub-labels" aria-hidden="true">
              <span className="start">{fmtMonth(dayToDate(start, 0))} 2019</span>
              <span className="mark" style={{ left: `${(lockdownIndex / (n - 1)) * 100}%` }}>
                Lockdown
              </span>
              <span className="end">{fmtMonth(dayToDate(start, n - 1))} 2020</span>
            </div>
          </div>
        </div>
        <div className="scrub-date" aria-live="polite">
          <span>Test day (2019–20)</span>
          <strong>{fmtLong(dayToDate(start, day))}</strong>
        </div>
        <div className="kbd-hint" aria-hidden="true">
          <kbd>Space</kbd> play <kbd>←</kbd>
          <kbd>→</kbd> day <kbd>⇧</kbd> week
        </div>
      </div>
    </div>
  );
}

function ForecastSection({ city, day, start, onDay }: { city: City; day: number; start: number; onDay: (d: number) => void }) {
  const [span, setSpan] = useState("90");
  const [view, setView] = useState<"chart" | "table">("chart");
  const f = city.forecast[day];
  const o = city.observed[day];
  const p = city.persistence[day];
  const date = dayToDate(start, day);
  const spanDays = span === "all" ? city.observed.length : Number(span);
  const [i0, i1] = windowFor(city.observed.length, day, spanDays);
  const rows = [];
  for (let i = i1; i >= i0; i--) {
    const fo = city.forecast[i];
    const ob = city.observed[i];
    rows.push([fmtDate(dayToDate(start, i)), fmtNum(fo, 1), fmtNum(ob, 1), fmtNum(city.persistence[i], 1), fo != null && ob != null ? fmtSigned(fo - ob, 1) : "–"]);
  }
  const closer = o != null && f != null && p != null ? Math.sign(Math.abs(p - o) - Math.abs(f - o)) : null;

  return (
    <section className="section" id="forecast">
      <div className="wrap">
        <SectionHead num="01" kicker="The exam, replayed" title={`Forecast vs reality in ${city.name}, 2019–20`}>
          This replays the model's test year, July 2019 to July 2020. For each day, the blue line is what the model forecast the evening before and the solid black (white in dark mode) line is what the ground stations actually measured. The dashed grey line is the simple "same as today" guess it has to beat. Use the slider above to pick a day or press play to watch the year go by.
        </SectionHead>
        <div className="forecast-grid">
          <div className="card forecast-card">
            <div>
              <p className="muted small" style={{ margin: 0 }}>
                Forecast for
              </p>
              <p className="card-date">{fmtLong(date)}</p>
            </div>
            {f == null ? (
              <p className="muted">No forecast for this day: the input data is missing.</p>
            ) : (
              <div className="gauge-wrap">
                <Gauge value={f} label={`Forecast ${Math.round(f)} µg/m³`} />
                <div className="gauge-readout">
                  <span className="big-num mono">
                    <TweenNumber value={f} />
                  </span>
                  <span className="unit">µg/m³ PM2.5</span>
                </div>
                <Chip value={f} large />
              </div>
            )}
            <dl className="compare">
              <div className="compare-row">
                <dt>Observed</dt>
                <dd>
                  {fmtNum(o)}
                  {o != null && <Chip value={o} />}
                </dd>
              </div>
              <div className="compare-row">
                <dt>
                  Persistence<small>yesterday's value carried forward</small>
                </dt>
                <dd>
                  {fmtNum(p)}
                  {p != null && <Chip value={p} />}
                </dd>
              </div>
            </dl>
            {closer != null && f != null && o != null && p != null && (
              <div className="errors">
                <div className="error-box">
                  <span>Model error</span>
                  <strong className="tabular">{fmtSigned(f - o)}</strong>
                </div>
                <div className="error-box">
                  <span>Persistence error</span>
                  <strong className="tabular">{fmtSigned(p - o)}</strong>
                </div>
                <p className="verdict">{closer > 0 ? "The model was closer to the observed value on this day." : closer < 0 ? "Persistence was closer on this day." : "Both were equally close on this day."}</p>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-head">
              <div>
                <p className="card-title">Forecast against observation</p>
                <p className="card-sub">Daily mean PM2.5 in µg/m³, shaded by CPCB category</p>
              </div>
              <div className="card-tools">
                <Segmented
                  label="Time range"
                  value={span}
                  onChange={setSpan}
                  options={[
                    { value: "30", label: "30 d" },
                    { value: "90", label: "90 d" },
                    { value: "180", label: "180 d" },
                    { value: "all", label: "Year" },
                  ]}
                />
                <Segmented
                  label="View"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "chart", label: "Chart" },
                    { value: "table", label: "Table" },
                  ]}
                />
              </div>
            </div>
            {view === "chart" ? <ForecastChart city={city} day={day} start={start} span={spanDays} onSelect={onDay} /> : <DataTable columns={["Date", "Forecast", "Observed", "Persistence", "Model error"]} rows={rows} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function AccuracySection({ cities, selected, onSelect }: { cities: City[]; selected: string; onSelect: (c: string) => void }) {
  const [period, setPeriod] = useState<Period>("winter");
  const [view, setView] = useState<"chart" | "table">("chart");
  const rows = useMemo(
    () =>
      cities
        .map((c) => ({ city: c.name, ...c.accuracy[period] }))
        .map((r) => ({ ...r, change: r.model / r.persistence - 1 }))
        .sort((a, b) => a.change - b.change),
    [cities, period],
  );
  const wins = rows.filter((r) => r.change < 0).length;
  const medianChange = median(rows.map((r) => r.change));
  const maxValue = Math.max(...rows.map((r) => Math.max(r.model, r.persistence)));
  return (
    <section className="section" id="accuracy">
      <div className="wrap">
        <SectionHead num="02" kicker="Exam results" title="The report card: did it beat “tomorrow equals today”?">
          Section 01 showed the test one day at a time for one city. This is the final score for all 17 cities: every day of the test boiled down to one number, how far off the forecasts were on average. The benchmark is the simple guess that tomorrow will be like today (called persistence), which is surprisingly hard to beat because pollution changes slowly. Use the buttons to switch between normal months and the COVID lockdown, when pollution suddenly behaved in ways the model had never seen.
        </SectionHead>
        <div className="card">
          <div className="card-head">
            <div className="stat-row">
              <div className="stat">
                <strong>
                  {wins} of {rows.length}
                </strong>
                <span>cities where the model beat the guess</span>
              </div>
              <div className="stat">
                <strong>{Math.abs(medianChange * 100).toFixed(1)}%</strong>
                <span>{medianChange <= 0 ? "smaller" : "bigger"} misses than the guess, in a typical city</span>
              </div>
            </div>
            <div className="card-tools">
              <Segmented
                label="Period"
                value={period}
                onChange={setPeriod}
                options={[
                  { value: "winter", label: "Normal months · Jul 2019 – Mar 2020" },
                  { value: "lockdown", label: "COVID lockdown · Mar – Jul 2020" },
                ]}
              />
              <Segmented
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { value: "chart", label: "Chart" },
                  { value: "table", label: "Table" },
                ]}
              />
            </div>
          </div>
          <div className="legend">
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "var(--forecast)" }} />
              Model's average miss
            </span>
            <span className="legend-item">
              <span className="legend-ring" />
              "Same as today" guess's average miss
            </span>
            <span className="legend-item">Further left is better. Right column: how much smaller the model's misses were</span>
          </div>
          {view === "chart" ? (
            <DotRows
              rows={rows.map((r) => ({
                key: r.city,
                label: r.city,
                a: r.persistence,
                b: r.model,
                right: fmtPct(r.change, 1),
                rightClass: r.change < 0 ? "good" : "bad",
                tooltip: (
                  <>
                    <div className="tt-title">{r.city}</div>
                    <div className="tt-row">
                      <span className="legend-dot" style={{ background: "var(--forecast)" }} />
                      <span>Model, average miss</span>
                      <span className="v">{r.model.toFixed(2)}</span>
                    </div>
                    <div className="tt-row">
                      <span className="legend-ring" />
                      <span>Guess, average miss</span>
                      <span className="v">{r.persistence.toFixed(2)}</span>
                    </div>
                    <div className="tt-note">
                      {r.days} days scored · leans {r.bias >= 0 ? "high" : "low"} by {Math.abs(r.bias).toFixed(1)} µg/m³ on average
                    </div>
                  </>
                ),
              }))}
              domain={[0, maxValue * 1.04]}
              selected={selected}
              onSelect={onSelect}
              tickFormat={(v) => String(v)}
              axisTitle="Average miss, µg/m³ (lower is better)"
            />
          ) : (
            <DataTable columns={["City", "Days", "Model MAE", "Persistence MAE", "Change", "Bias"]} rows={rows.map((r) => [r.city, r.days, r.model.toFixed(2), r.persistence.toFixed(2), fmtPct(r.change, 1), fmtSigned(r.bias, 2)])} />
          )}
          <p className="caption">
            One walk-forward run per city with monthly retraining; differences for single cities were not tested for significance. For Kolkata, a paired bootstrap over the winter test days gives a 95% interval for the change in MAE of −2.04 to −0.87 µg/m³.
          </p>
        </div>
      </div>
    </section>
  );
}

function LockdownSection({ data, selected, onSelect }: { data: Loaded["lockdown"]; selected: string; onSelect: (c: string) => void }) {
  const [pollutant, setPollutant] = useState<Pollutant>("NO2");
  const [view, setView] = useState<"chart" | "table">("chart");
  const start = parseDay(data.dates.start);
  const series = data.series.find((s) => s.city === selected && s.pollutant === pollutant);
  const effects = data.effects.filter((e) => e.pollutant === pollutant).sort((a, b) => a.lockdown - b.lockdown);
  const own = effects.find((e) => e.city === selected);
  const medLockdown = median(effects.map((e) => e.lockdown));
  const medPlacebo = median(effects.map((e) => e.placebo));
  const name = pollutant === "NO2" ? "NO₂" : "PM2.5";
  return (
    <section className="section" id="lockdown">
      <div className="wrap">
        <SectionHead num="03" kicker="Natural experiment" title="What the 2020 lockdown did to the air">
          A side experiment using the same 2020 data. When India locked down on 25 March 2020, traffic and industry stopped. To measure how much cleaner that made the air, a model trained only on weather and season predicts what pollution would have been without the lockdown. The gap to what was measured estimates the lockdown's effect. A placebo run on 2019, a year without a lockdown, shows how far to trust it.
        </SectionHead>
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-head">
            <div className="stat-row">
              <div className="stat">
                <strong>{own ? fmtPct(own.lockdown) : "–"}</strong>
                <span>
                  {name} in {selected}, 25 Mar – 1 Jul 2020
                </span>
              </div>
              <div className="stat">
                <strong>{own ? fmtPct(own.placebo) : "–"}</strong>
                <span>same method on 2019 (placebo)</span>
              </div>
            </div>
            <Segmented
              label="Pollutant"
              value={pollutant}
              onChange={setPollutant}
              options={[
                { value: "NO2", label: "NO₂ · traffic" },
                { value: "PM2.5", label: "PM2.5" },
              ]}
            />
          </div>
          {series ? <LockdownChart series={series} start={start} /> : <p className="muted">Not enough training data for {selected}.</p>}
          <p className="caption">7-day means. Shaded bands mark lockdown phases 1–4 and the first unlock phase.</p>
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <p className="card-title">{name}: lockdown effect against the 2019 placebo, all cities</p>
              <p className="card-sub">
                Median lockdown effect {fmtPct(medLockdown)}; median placebo {fmtPct(medPlacebo)}. A placebo far from zero means the method alone produces a change of that size.
              </p>
            </div>
            <Segmented
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: "chart", label: "Chart" },
                { value: "table", label: "Table" },
              ]}
            />
          </div>
          <div className="legend">
            <span className="legend-item">
              <span className="legend-dot" style={{ background: "var(--forecast)" }} />
              Lockdown 2020
            </span>
            <span className="legend-item">
              <span className="legend-ring" />
              Placebo 2019
            </span>
            <span className="legend-item">Right column: lockdown minus placebo</span>
          </div>
          {view === "chart" ? (
            <DotRows
              rows={effects.map((e) => ({
                key: e.city,
                label: e.city,
                a: e.placebo,
                b: e.lockdown,
                right: fmtPct(e.lockdown - e.placebo),
                rightClass: "",
                tooltip: (
                  <>
                    <div className="tt-title">{e.city}</div>
                    <div className="tt-row">
                      <span className="legend-dot" style={{ background: "var(--forecast)" }} />
                      <span>Lockdown 2020</span>
                      <span className="v">{fmtPct(e.lockdown)}</span>
                    </div>
                    <div className="tt-row">
                      <span className="legend-ring" />
                      <span>Placebo 2019</span>
                      <span className="v">{fmtPct(e.placebo)}</span>
                    </div>
                    <div className="tt-note">Lockdown minus placebo {fmtPct(e.lockdown - e.placebo)} · {e.days} days</div>
                  </>
                ),
              }))}
              domain={[-1, 0.6]}
              selected={selected}
              onSelect={onSelect}
              tickFormat={(v) => fmtPct(v)}
              axisTitle={`Observed against counterfactual, ${name}`}
              zero
              references={[{ value: medLockdown, label: `median ${fmtPct(medLockdown)}`, color: "var(--forecast)" }]}
            />
          ) : (
            <DataTable columns={["City", "Lockdown 2020", "Placebo 2019", "Lockdown − placebo", "Days"]} rows={effects.map((e) => [e.city, fmtPct(e.lockdown), fmtPct(e.placebo), fmtPct(e.lockdown - e.placebo), e.days])} />
          )}
          <p className="caption">Values beyond the axis are pinned to its edge and marked with an arrow; the table lists them exactly. Single-city placebos are noisy, so the medians are the more reliable summary.</p>
        </div>
      </div>
    </section>
  );
}

function MethodSection() {
  const steps = [
    { num: "Part 1", title: "Set the bar", text: "PM2.5 barely changes from one day to the next (lag-1 correlation 0.93), so “tomorrow equals today” is hard to beat.", metric: "12.97", unit: "MAE to beat", link: "01_exploration_and_baselines.ipynb" },
    { num: "Part 2", title: "One city is not enough", text: "Trained on Kolkata's single winter, every model over-predicted the cleaner test winter. LightGBM lost to persistence; ridge only tied.", metric: "15.79", unit: "LightGBM MAE", link: "02_forecasting_models.ipynb" },
    { num: "Part 2b", title: "Learn from 17 cities", text: "On a log scale, relative changes are comparable across cities. Up to five winters per city removed the bias.", metric: "11.55", unit: "MAE, −11%", link: "02b_many_cities.ipynb" },
    { num: "Part 3", title: "Test it on a shock", text: "The lockdown cut Kolkata's NO₂ by two thirds against a weather counterfactual. A 2019 placebo keeps the PM2.5 estimate honest.", metric: "−67%", unit: "NO₂, Kolkata", link: "03_lockdown_natural_experiment.ipynb" },
    { num: "Part 4", title: "Go live", text: "A first version trained on CAMS model estimates missed Diwali and was twice as far off as guessing. Retrained on real station readings from 2015 to now, it beats the guess again.", metric: "11.6", unit: "MAE vs 12.8", link: "../src/aqi/live.py" },
  ];
  return (
    <section className="section" id="method">
      <div className="wrap">
        <SectionHead num="04" kicker="Method" title="From a failed model to a working one">
          All evaluation is chronological: each month, models are retrained on everything before it and forecast the days of that month. No shuffled splits, no peeking at the test winter.
        </SectionHead>
        <div className="steps">
          {steps.map((s) => (
            <article key={s.num} className="step">
              <span className="step-num">{s.num}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <div className="step-metric">
                {s.metric}
                <span>{s.unit}</span>
              </div>
              <a href={`${REPO}/${s.link}`} target="_blank" rel="noreferrer">
                {s.link.endsWith(".ipynb") ? "Read the notebook" : "Read the code"} →
              </a>
            </article>
          ))}
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <p className="card-title">Kolkata, winter test period: mean absolute error by model</p>
              <p className="card-sub">1 Jul 2019 – 24 Mar 2020, 268 days. Lower is better; bars left of the dashed line beat persistence.</p>
            </div>
          </div>
          <RoadChart />
          <p className="caption">* Uses the forecast day's observed weather as a stand-in for a weather forecast, so it is an upper bound on what a real forecast could add.</p>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div>
          <h4>About this page</h4>
          <p>The top of the page shows the live forecast, refreshed each time the forecasting script runs. The sections under “Behind the scenes” replay the model's test on July 2019 – July 2020, the last year of the public station data. Every forecast shown, live or replayed, uses only data available the evening before.</p>
          <p>
            Analysis and code: <a href="https://github.com/parnikasen/pm25-forecasting">github.com/parnikasen/pm25-forecasting</a>
          </p>
        </div>
        <div>
          <h4>Data</h4>
          <p>Pollution, 2015–2020: Central Pollution Control Board station readings, compiled in the Kaggle dataset “Air Quality Data in India (2015–2020)”.</p>
          <p>Pollution, July 2020 onwards: official CPCB, state-board and US Embassy monitors via OpenAQ, averaged per city.</p>
          <p>CAMS atmospheric model estimates (via Open-Meteo) are used only as an extra model input, never as the measured value.</p>
          <p>Weather: Open-Meteo (ERA5 reanalysis for past days, weather models for tomorrow), one point per city.</p>
        </div>
      </div>
    </footer>
  );
}
