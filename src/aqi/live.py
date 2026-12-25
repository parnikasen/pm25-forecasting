import json
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import requests

from aqi.data import CITIES, DAILY_WEATHER, HOURLY_WEATHER, ROOT, load_cities
from aqi.features import build_log_features, build_pooled, feature_groups
from aqi.models import lightgbm

TZ = "Asia/Kolkata"
OUT = ROOT / "web" / "public" / "data" / "live.json"
POLLUTANT_MAP = {
    "pm2_5": "PM2.5", "pm10": "PM10", "nitrogen_dioxide": "NO2",
    "carbon_monoxide": "CO", "sulphur_dioxide": "SO2", "ozone": "O3",
}


def columns_for(X):
    groups = feature_groups(X.columns)
    return groups["pollution"] + groups["calendar"] + groups["weather today"] + ["latitude"]


def train_final():
    data = load_cities()
    X, y = build_pooled(data, CITIES)
    columns = columns_for(X)
    anchor = X["pm25_lag0"]
    usable = y.notna() & anchor.notna()
    model = lightgbm().fit(X.loc[usable, columns], (y - anchor)[usable])
    return model, columns


def get_many(url, params):
    names = list(CITIES)
    params = {
        **params,
        "latitude": ",".join(str(CITIES[c][0]) for c in names),
        "longitude": ",".join(str(CITIES[c][1]) for c in names),
        "timezone": TZ,
    }
    response = requests.get(url, params=params, timeout=120)
    response.raise_for_status()
    payload = response.json()
    payload = payload if isinstance(payload, list) else [payload]
    return dict(zip(names, payload))


def daily_air(payload):
    hourly = pd.DataFrame(payload["hourly"])
    hourly["date"] = pd.to_datetime(hourly["time"]).dt.normalize()
    daily = hourly.drop(columns="time").groupby("date").mean().rename(columns=POLLUTANT_MAP)
    daily["CO"] = daily["CO"] / 1000
    return daily


def daily_weather(payload):
    daily = pd.DataFrame(payload["daily"]).rename(columns={"time": "date"})
    daily["date"] = pd.to_datetime(daily["date"])
    hourly = pd.DataFrame(payload["hourly"])
    hourly["date"] = pd.to_datetime(hourly["time"]).dt.normalize()
    blh = hourly.groupby("date")["boundary_layer_height"].agg(blh_mean="mean", blh_min="min")
    return daily.set_index("date").join(blh)


def fetch_recent(past_days=40):
    air = get_many(
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        {"hourly": ",".join(POLLUTANT_MAP), "past_days": past_days, "forecast_days": 3},
    )
    weather = get_many(
        "https://api.open-meteo.com/v1/forecast",
        {"daily": ",".join(DAILY_WEATHER), "hourly": ",".join(HOURLY_WEATHER), "past_days": past_days, "forecast_days": 3},
    )
    return {city: daily_air(air[city]).join(daily_weather(weather[city]), how="left") for city in CITIES}


def forecast_city(model, columns, city, frame, today):
    tomorrow = today + pd.Timedelta(days=1)
    history = frame.loc[:today]
    X, _ = build_log_features(history, CITIES[city][0])
    row = X.loc[[today], columns]
    if row[["pm25_lag0"]].isna().any(axis=None):
        return None
    value = float(np.expm1(model.predict(row)[0] + row["pm25_lag0"].iloc[0]))
    recent = history["PM2.5"].iloc[-14:]
    return {
        "city": city,
        "origin": today.strftime("%Y-%m-%d"),
        "date": tomorrow.strftime("%Y-%m-%d"),
        "forecast": round(max(value, 0), 1),
        "cams": round(float(frame.loc[tomorrow, "PM2.5"]), 1) if tomorrow in frame.index else None,
        "today": round(float(history["PM2.5"].iloc[-1]), 1),
        "history": [{"date": d.strftime("%Y-%m-%d"), "pm25": round(float(v), 1)} for d, v in recent.items()],
    }


def run():
    model, columns = train_final()
    now = datetime.now(ZoneInfo(TZ))
    today = pd.Timestamp(now.date()) - pd.Timedelta(days=0 if now.hour >= 18 else 1)
    recent = fetch_recent()
    rows = [forecast_city(model, columns, city, frame, today) for city, frame in recent.items()]
    rows = sorted([r for r in rows if r], key=lambda r: -r["forecast"])
    payload = {"generated": now.isoformat(timespec="minutes"), "origin": today.strftime("%Y-%m-%d"), "cities": rows}
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run()
    print(result["generated"], len(result["cities"]), "cities")
    for r in result["cities"]:
        print(f"{r['city']:<20} today {r['today']:>6}  forecast {r['forecast']:>6}  cams {r['cams']}")
