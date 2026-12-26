import time

import numpy as np
import pandas as pd

from aqi.data import CITIES, DAILY_WEATHER, HOURLY_WEATHER, RAW, load_city_day
from aqi.recent import get, load_recent

WEATHER_COLS = DAILY_WEATHER + ["blh_mean", "blh_min"]
GAP = ("2020-06-25", "2022-09-05")


def gap_weather(city):
    path = RAW / f"weather_gap_{city.lower()}.csv"
    if path.exists():
        return pd.read_csv(path, parse_dates=["date"], index_col="date")
    latitude, longitude = CITIES[city]
    payload = get("https://archive-api.open-meteo.com/v1/archive", {
        "latitude": latitude, "longitude": longitude, "start_date": GAP[0], "end_date": GAP[1],
        "daily": ",".join(DAILY_WEATHER), "hourly": ",".join(HOURLY_WEATHER), "timezone": "Asia/Kolkata",
    })
    daily = pd.DataFrame(payload["daily"]).rename(columns={"time": "date"})
    daily["date"] = pd.to_datetime(daily["date"])
    hourly = pd.DataFrame(payload["hourly"])
    hourly["date"] = pd.to_datetime(hourly["time"]).dt.normalize()
    blh = hourly.groupby("date")["boundary_layer_height"].agg(blh_mean="mean", blh_min="min")
    frame = daily.set_index("date").join(blh)
    frame.to_csv(path)
    time.sleep(3)
    return frame


def combined_city(city, stations, recent):
    old = load_city_day(city)
    old_weather = pd.read_csv(RAW / f"weather_{city.lower()}.csv", parse_dates=["date"], index_col="date")
    weather = pd.concat([recent[WEATHER_COLS], gap_weather(city)[WEATHER_COLS], old_weather[WEATHER_COLS]])
    weather = weather[~weather.index.duplicated(keep="first")].sort_index()
    pm = pd.concat([old["PM2.5"].loc[: "2020-06-30"], stations.set_index("date")["pm25"].loc["2020-07-01":]])
    index = pd.date_range(pm.index.min(), max(pm.index.max(), recent.index.max()), freq="D")
    frame = pd.DataFrame(index=index)
    frame.index.name = "Date"
    frame["PM2.5"] = pm.reindex(index)
    coverage = stations.set_index("date")["coverage"] if "coverage" in stations else pd.Series(dtype=float)
    frame["pm25_coverage"] = coverage.reindex(index)
    frame.loc[: "2020-06-30", "pm25_coverage"] = 100.0
    frame = frame.join(weather.reindex(index))
    cams = recent[["PM2.5", "PM10", "NO2", "CO"]].rename(columns=lambda c: f"cams_{c}")
    frame = frame.join(cams.reindex(index))
    for col in ["PM10", "NO2", "CO", "SO2", "O3"]:
        frame[col] = np.nan
    return frame


def load_combined():
    stations = pd.read_csv(RAW / "openaq_city_daily.csv", parse_dates=["date"])
    recent = load_recent()
    frames = {city: combined_city(city, stations[stations.city == city], recent.loc[city]) for city in CITIES}
    return pd.concat(frames, names=["City", "Date"])


if __name__ == "__main__":
    data = load_combined()
    years = data.assign(year=data.index.get_level_values("Date").year).groupby([pd.Grouper(level="City"), "year"])["PM2.5"].count().unstack().fillna(0).astype(int)
    print(years.to_string())
    print(data[["PM2.5", "temperature_2m_mean", "blh_mean", "cams_PM2.5"]].isna().mean().round(3))
