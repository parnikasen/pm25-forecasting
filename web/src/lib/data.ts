export type Period = "winter" | "lockdown";
export type Pollutant = "PM2.5" | "NO2";
export type Num = number | null;

export interface Accuracy {
  days: number;
  model: number;
  persistence: number;
  bias: number;
}

export interface City {
  name: string;
  lat: number;
  lon: number;
  start: string;
  observed: Num[];
  forecast: Num[];
  persistence: Num[];
  accuracy: Record<Period, Accuracy>;
}

export interface ForecastData {
  dates: { start: string; end: string };
  periods: Record<Period, [string, string]>;
  cities: City[];
}

export interface LockdownSeries {
  city: string;
  pollutant: Pollutant;
  observed: Num[];
  expected: Num[];
}

export interface Effect {
  city: string;
  pollutant: Pollutant;
  placebo: number;
  lockdown: number;
  days: number;
}

export interface LockdownData {
  dates: { start: string; end: string };
  series: LockdownSeries[];
  effects: Effect[];
}

export type LiveDay = { date: string; predicted: number; actual: number | null; yesterday: number | null; provisional?: boolean; based_on?: string; days_ahead?: number };
export type LiveStats = { days: number; model_error: number; same_as_yesterday_error: number; category_hits: number };
export type LiveCity = { city: string; days: LiveDay[]; stats: LiveStats | null; cams_tomorrow?: number | null; live_feed?: { updated: string; stations: number } | null };
export type ModelCheck = { start: string; end: string; live_model?: string; horizons: { days_ahead: number; points: number; guess: { error: number; right_category: number }; model: { error: number; right_category: number } }[] };
export type Live = { training: { start: string; end: string; track_cutoff: string }; generated: string; today: string; today_complete: boolean; overall: LiveStats; cities: LiveCity[]; history: { start: string; cities: Record<string, Num[]> } };

export interface Loaded {
  forecasts: ForecastData;
  lockdown: LockdownData;
  live: Live | null;
  check: ModelCheck | null;
}

export const CATEGORIES = [
  { name: "Good", low: 0, high: 30 },
  { name: "Satisfactory", low: 30, high: 60 },
  { name: "Moderate", low: 60, high: 90 },
  { name: "Poor", low: 90, high: 120 },
  { name: "Very poor", low: 120, high: 250 },
  { name: "Severe", low: 250, high: Infinity },
];

export const categoryOf = (value: number) => {
  const index = CATEGORIES.findIndex((c) => value <= c.high);
  return index < 0 ? CATEGORIES.length - 1 : index;
};

export const PHASES = [
  { start: "2020-03-25", end: "2020-04-14", name: "L1" },
  { start: "2020-04-15", end: "2020-05-03", name: "L2" },
  { start: "2020-05-04", end: "2020-05-17", name: "L3" },
  { start: "2020-05-18", end: "2020-05-31", name: "L4" },
  { start: "2020-06-01", end: "2020-07-01", name: "Unlock 1" },
];

export const LOCKDOWN_DATE = "2020-03-25";
export const DAY = 86_400_000;
export const parseDay = (s: string) => Date.parse(`${s}T00:00:00Z`);
export const dayToDate = (start: number, i: number) => new Date(start + i * DAY);
export const indexOf = (start: number, s: string) => Math.round((parseDay(s) - start) / DAY);

export const numbers = (values: Num[]) => values.filter((v): v is number => v != null);
export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN);
export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function rolling(values: Num[], window: number, minPeriods: number): Num[] {
  return values.map((_, i) => {
    const slice = numbers(values.slice(Math.max(0, i - window + 1), i + 1));
    return slice.length >= minPeriods ? mean(slice) : null;
  });
}

export async function loadAll(): Promise<Loaded> {
  const base = import.meta.env.BASE_URL;
  const [forecasts, lockdown, live, check] = await Promise.all([
    fetch(`${base}data/forecasts.json`).then((r) => r.json()),
    fetch(`${base}data/lockdown.json`).then((r) => r.json()),
    fetch(`${base}data/live.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${base}data/model_check.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { forecasts, lockdown, live, check };
}

export const REPO = "https://github.com/parnikasen/pm25-forecasting/blob/main/notebooks";
