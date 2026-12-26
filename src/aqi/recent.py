import time
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import requests

from aqi.data import CITIES, DAILY_WEATHER, HOURLY_WEATHER, RAW

START = "2022-09-01"
POLLUTANT_MAP = {
    "pm2_5": "PM2.5", "pm10": "PM10", "nitrogen_dioxide": "NO2",
    "carbon_monoxide": "CO", "sulphur_dioxide": "SO2", "ozone": "O3",
}


def get(url, params):
    for _ in range(6):
        try:
            response = requests.get(url, params=params, timeout=180)
        except requests.exceptions.Timeout:
            time.sleep(30)
            continue
        if response.status_code != 429:
            response.raise_for_status()
            return response.json()
        time.sleep(65)
    raise RuntimeError(f"Gave up on {url}")


def daily_from_hourly(hourly):
    frame = pd.DataFrame(hourly)
    frame["date"] = pd.to_datetime(frame.pop("time")).dt.normalize()
    return frame.groupby("date").mean()


def fetch_city(city, start, end):
    latitude, longitude = CITIES[city]
    base = {"latitude": latitude, "longitude": longitude, "start_date": start, "end_date": end, "timezone": "Asia/Kolkata"}
    air = get("https://air-quality-api.open-meteo.com/v1/air-quality", {**base, "hourly": ",".join(POLLUTANT_MAP)})
    air = daily_from_hourly(air["hourly"]).rename(columns=POLLUTANT_MAP)
    air["CO"] = air["CO"] / 1000
    weather = get("https://archive-api.open-meteo.com/v1/archive", {**base, "daily": ",".join(DAILY_WEATHER), "hourly": ",".join(HOURLY_WEATHER)})
    daily = pd.DataFrame(weather["daily"]).rename(columns={"time": "date"})
    daily["date"] = pd.to_datetime(daily["date"])
    hourly = pd.DataFrame(weather["hourly"])
    hourly["date"] = pd.to_datetime(hourly["time"]).dt.normalize()
    blh = hourly.groupby("date")["boundary_layer_height"].agg(blh_mean="mean", blh_min="min")
    return air.join(daily.set_index("date").join(blh), how="left")


def load_recent(pause=3.0):
    end = (pd.Timestamp(datetime.now(ZoneInfo("Asia/Kolkata")).date()) - pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    frames = {}
    for city in CITIES:
        path = RAW / f"recent_{city.lower()}.csv"
        cached = pd.read_csv(path, parse_dates=["date"], index_col="date") if path.exists() else None
        if cached is not None and cached.index.max() >= pd.Timestamp(end):
            frames[city] = cached
            continue
        start = START if cached is None else (cached.index.max() - pd.Timedelta(days=3)).strftime("%Y-%m-%d")
        fresh = fetch_city(city, start, end)
        frame = fresh if cached is None else pd.concat([cached[cached.index < fresh.index.min()], fresh])
        RAW.mkdir(parents=True, exist_ok=True)
        frame.to_csv(path)
        frames[city] = frame
        time.sleep(pause)
    return pd.concat({city: frame.asfreq("D") for city, frame in frames.items()}, names=["City", "Date"])


if __name__ == "__main__":
    data = load_recent()
    print(data.shape)
    print(data.groupby(level="City")["PM2.5"].agg(["count", "mean"]).round(1))
    print(data.isna().mean().round(3))
