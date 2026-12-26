import json
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import requests

from aqi.data import CITIES, DAILY_WEATHER, HOURLY_WEATHER, ROOT
from aqi.evaluate import BANDS
from aqi.features import build_log_features, build_pooled
from aqi.recent import START, load_recent
from aqi.retrain import columns_for, fit

TZ = "Asia/Kolkata"
OUT = ROOT / "web" / "public" / "data" / "live.json"
POLLUTANT_MAP = {
    "pm2_5": "PM2.5", "pm10": "PM10", "nitrogen_dioxide": "NO2",
    "carbon_monoxide": "CO", "sulphur_dioxide": "SO2", "ozone": "O3",
}


def train_models(archive, today, days=14):
    Xr, yr = build_pooled(archive, CITIES)
    columns = columns_for(Xr)
    target = Xr.index.get_level_values("Date") + pd.Timedelta(days=1)
    window = today - pd.Timedelta(days=days)
    track = fit(Xr[target < window], yr[target < window], columns)
    now = fit(Xr[target < today], yr[target < today], columns)
    return {"track": track, "now": now, "window": window, "trained_to": (today - pd.Timedelta(days=1)).strftime("%Y-%m-%d")}, columns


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


def fetch_recent(past_days=92):
    air = get_many(
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        {"hourly": ",".join(POLLUTANT_MAP), "past_days": past_days, "forecast_days": 3},
    )
    weather = get_many(
        "https://api.open-meteo.com/v1/forecast",
        {"daily": ",".join(DAILY_WEATHER), "hourly": ",".join(HOURLY_WEATHER), "past_days": past_days, "forecast_days": 3},
    )
    return {city: daily_air(air[city]).join(daily_weather(weather[city]), how="left") for city in CITIES}


def band(value):
    return next(i for i, (low, high, _) in enumerate(BANDS) if value < high)


def forecast_city(models, columns, city, frame, today, days=14):
    X, _ = build_log_features(frame.loc[:today], CITIES[city][0])
    actual = frame["PM2.5"]
    rows = []
    for target in pd.date_range(today - pd.Timedelta(days=days), today + pd.Timedelta(days=1)):
        origin = target - pd.Timedelta(days=1)
        if origin not in X.index or pd.isna(X.loc[origin, "pm25_lag0"]):
            continue
        row = X.loc[[origin], columns]
        model = models["track"] if target < today else models["now"]
        predicted = float(np.expm1(model.predict(row)[0] + row["pm25_lag0"].iloc[0]))
        observed = actual.get(target) if target <= today else None
        rows.append({
            "date": target.strftime("%Y-%m-%d"),
            "predicted": round(max(predicted, 0), 1),
            "actual": None if observed is None or pd.isna(observed) else round(float(observed), 1),
            "yesterday": None if pd.isna(actual.get(origin)) else round(float(actual.get(origin)), 1),
        })
    tomorrow = today + pd.Timedelta(days=1)
    past = [r for r in rows if r["date"] < today.strftime("%Y-%m-%d") and r["actual"] is not None and r["yesterday"] is not None]
    stats = None
    if past:
        stats = {
            "days": len(past),
            "model_error": round(float(np.mean([abs(r["predicted"] - r["actual"]) for r in past])), 1),
            "same_as_yesterday_error": round(float(np.mean([abs(r["yesterday"] - r["actual"]) for r in past])), 1),
            "category_hits": int(sum(band(r["predicted"]) == band(r["actual"]) for r in past)),
        }
    return {
        "city": city,
        "days": rows,
        "stats": stats,
        "cams_tomorrow": round(float(actual[tomorrow]), 1) if tomorrow in actual.index and pd.notna(actual[tomorrow]) else None,
    }


def run():
    now = datetime.now(ZoneInfo(TZ))
    today = pd.Timestamp(now.date())
    archive = load_recent()
    recent = {city: archive.loc[city].combine_first(frame) for city, frame in fetch_recent().items()}
    models, columns = train_models(archive, today)
    rows = [forecast_city(models, columns, city, frame, today) for city, frame in recent.items()]
    rows = [r for r in rows if r["days"] and r["days"][-1]["date"] > today.strftime("%Y-%m-%d")]
    rows.sort(key=lambda r: -r["days"][-1]["predicted"])
    scored = [r["stats"] for r in rows if r["stats"]]
    overall = {
        "days": sum(s["days"] for s in scored),
        "model_error": round(sum(s["model_error"] * s["days"] for s in scored) / sum(s["days"] for s in scored), 1),
        "same_as_yesterday_error": round(sum(s["same_as_yesterday_error"] * s["days"] for s in scored) / sum(s["days"] for s in scored), 1),
        "category_hits": sum(s["category_hits"] for s in scored),
    }
    first = max(frame.index.min() for frame in recent.values())
    span = pd.date_range(first, today - pd.Timedelta(days=1))
    history = {
        "start": first.strftime("%Y-%m-%d"),
        "cities": {
            city: [None if pd.isna(v) else round(float(v), 1) for v in frame["PM2.5"].reindex(span)]
            for city, frame in recent.items()
        },
    }
    payload = {
        "generated": now.isoformat(timespec="minutes"),
        "today": today.strftime("%Y-%m-%d"),
        "today_complete": now.hour >= 23,
        "overall": overall,
        "cities": rows,
        "history": history,
        "training": {"start": START, "end": models["trained_to"], "track_cutoff": (models["window"] - pd.Timedelta(days=1)).strftime("%Y-%m-%d")},
    }
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run()
    print(result["generated"], len(result["cities"]), "cities", result["overall"])
    for r in result["cities"]:
        d = {x["date"]: x for x in r["days"]}
        t = d[result["today"]]
        print(f"{r['city']:<20} today predicted {t['predicted']:>6} actual {t['actual']}  tomorrow {r['days'][-1]['predicted']:>6}  {r['stats']}")
