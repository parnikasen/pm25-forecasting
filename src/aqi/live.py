import json
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import requests

from aqi.combined import WEATHER_COLS, load_combined
from aqi.data import CITIES, DAILY_WEATHER, HOURLY_WEATHER, ROOT, load_cities
from aqi.evaluate import BANDS
from aqi.improve import BEST_FEATURES, BEST_PARAMS, FEATURE_SETS, BASE_PARAMS, dataset, reliable
from aqi.recent import POLLUTANT_MAP
from aqi.stations import load_station_pm25
from aqi.cpcb_now import city_now, snapshot
import lightgbm as lgb

HORIZONS = (1, 2, 3)

TZ = "Asia/Kolkata"
OUT = ROOT / "web" / "public" / "data" / "live.json"


def fit_model(X, y, mask, columns):
    anchor = X["pm25_lag0"]
    usable = mask & y.notna().to_numpy() & anchor.notna().to_numpy()
    return lgb.LGBMRegressor(**{**BASE_PARAMS, **BEST_PARAMS}).fit(X.loc[usable, columns], (y - anchor)[usable], categorical_feature=["city"])


def train_models(archive, today, days=14):
    X, y = dataset(reliable(archive), HORIZONS)
    columns = FEATURE_SETS[BEST_FEATURES](list(X.columns))
    horizon = X.index.get_level_values("Horizon")
    target = X.index.get_level_values("Date") + pd.to_timedelta(horizon, unit="D")
    window = today - pd.Timedelta(days=days)
    models = {"track": fit_model(X, y, np.asarray((horizon == 1) & (target < window)), columns)}
    for h in HORIZONS:
        models[h] = fit_model(X, y, np.asarray((horizon == h) & (target < today)), columns)
    first = archive["PM2.5"].dropna().index.get_level_values("Date").min()
    return {**models, "window": window, "start": first.strftime("%Y-%m-%d"), "trained_to": (today - pd.Timedelta(days=1)).strftime("%Y-%m-%d")}, columns


def extend(frame, live, tomorrow):
    index = pd.date_range(frame.index.min(), tomorrow, freq="D")
    frame = frame.reindex(index)
    frame.index.name = "Date"
    live = live.reindex(index)
    frame[WEATHER_COLS] = frame[WEATHER_COLS].combine_first(live[WEATHER_COLS])
    for col in ["PM2.5", "PM10", "NO2", "CO"]:
        frame[f"cams_{col}"] = frame[f"cams_{col}"].combine_first(live[col])
    return frame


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


def predict_row(model, X, key, columns):
    row = X.loc[[key], columns]
    return float(np.expm1(model.predict(row)[0] + row["pm25_lag0"].iloc[0]))


def forecast_city(models, columns, city, frame, X, today, days=14):
    actual = frame["PM2.5"]
    measured = actual.dropna().index
    rows = []
    for target in pd.date_range(today - pd.Timedelta(days=days), today + pd.Timedelta(days=1)):
        if target < today:
            origin, h, model = target - pd.Timedelta(days=1), 1, models["track"]
        else:
            before = measured[measured < target]
            if before.empty or (target - before.max()).days > max(HORIZONS):
                continue
            origin = before.max()
            h = (target - origin).days
            model = models[h]
        key = (city, origin, h)
        if key not in X.index or pd.isna(X.loc[key, "pm25_lag0"]):
            continue
        predicted = predict_row(model, X, key, columns)
        observed = actual.get(target) if target <= today else None
        coverage = frame["pm25_coverage"].get(target)
        rows.append({
            "date": target.strftime("%Y-%m-%d"),
            "predicted": round(max(predicted, 0), 1),
            "actual": None if observed is None or pd.isna(observed) else round(float(observed), 1),
            "yesterday": None if pd.isna(actual.get(target - pd.Timedelta(days=1))) else round(float(actual.get(target - pd.Timedelta(days=1))), 1),
            "provisional": bool(observed is not None and pd.notna(observed) and (pd.isna(coverage) or coverage < 50)),
            "based_on": origin.strftime("%Y-%m-%d"),
            "days_ahead": h,
        })
    past = [r for r in rows if r["date"] < today.strftime("%Y-%m-%d") and r["actual"] is not None and r["yesterday"] is not None and not r["provisional"]]
    stats = None
    if past:
        stats = {
            "days": len(past),
            "model_error": round(float(np.mean([abs(r["predicted"] - r["actual"]) for r in past])), 1),
            "same_as_yesterday_error": round(float(np.mean([abs(r["yesterday"] - r["actual"]) for r in past])), 1),
            "category_hits": int(sum(band(r["predicted"]) == band(r["actual"]) for r in past)),
        }
    return {"city": city, "days": rows, "stats": stats}


def run():
    now = datetime.now(ZoneInfo(TZ))
    today = pd.Timestamp(now.date())
    tomorrow = today + pd.Timedelta(days=1)
    load_cities()
    load_station_pm25(end=today.strftime("%Y-%m-%d"), refresh_sensors=True)
    data = load_combined()
    reliable = data["pm25_coverage"].fillna(0) >= 50
    archive = data[data.index.get_level_values("Date") < today].copy()
    archive.loc[~reliable.reindex(archive.index).to_numpy(), "PM2.5"] = np.nan
    models, columns = train_models(archive, today)
    live = fetch_recent(past_days=7)
    frames = {city: extend(data.loc[city], live[city], tomorrow) for city in CITIES}
    feed = {}
    try:
        current = city_now(snapshot())
    except Exception as error:
        print("CPCB live feed unavailable:", error)
        current = pd.DataFrame()
    for city, row in current.iterrows():
        if row["updated"].normalize() == today and row["updated"].hour >= 12 and pd.isna(frames[city]["PM2.5"].get(today)):
            frames[city].loc[today, "PM2.5"] = row["pm25"]
            frames[city].loc[today, "pm25_coverage"] = np.nan
            feed[city] = {"updated": row["updated"].strftime("%Y-%m-%dT%H:%M"), "stations": int(row["stations"])}
    X, _ = dataset(pd.concat(frames, names=["City", "Date"]), HORIZONS)
    rows = [forecast_city(models, columns, city, frame, X, today) for city, frame in frames.items()]
    for r in rows:
        r["live_feed"] = feed.get(r["city"])
    rows = [r for r in rows if r["days"] and r["days"][-1]["date"] > today.strftime("%Y-%m-%d")]
    rows.sort(key=lambda r: -r["days"][-1]["predicted"])
    scored = [r["stats"] for r in rows if r["stats"]]
    total = sum(s["days"] for s in scored)
    overall = {
        "days": total,
        "model_error": round(sum(s["model_error"] * s["days"] for s in scored) / total, 1),
        "same_as_yesterday_error": round(sum(s["same_as_yesterday_error"] * s["days"] for s in scored) / total, 1),
        "category_hits": sum(s["category_hits"] for s in scored),
    }
    span = pd.date_range(today - pd.Timedelta(days=92), today - pd.Timedelta(days=1))
    history = {
        "start": span[0].strftime("%Y-%m-%d"),
        "cities": {city: [None if pd.isna(v) else round(float(v), 1) for v in frame["PM2.5"].reindex(span)] for city, frame in frames.items()},
    }
    payload = {
        "generated": now.isoformat(timespec="minutes"),
        "today": today.strftime("%Y-%m-%d"),
        "today_complete": now.hour >= 23,
        "overall": overall,
        "cities": rows,
        "history": history,
        "training": {"start": models["start"], "end": models["trained_to"], "track_cutoff": (models["window"] - pd.Timedelta(days=1)).strftime("%Y-%m-%d")},
    }
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run()
    print(result["generated"], len(result["cities"]), "cities", result["overall"])
    for r in result["cities"]:
        d = {x["date"]: x for x in r["days"]}
        t = d.get(result["today"], {})
        print(f"{r['city']:<20} today predicted {t.get('predicted')} measured {t.get('actual')}  tomorrow {r['days'][-1]['predicted']:>6}  {r['stats']}")
