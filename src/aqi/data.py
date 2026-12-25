import shutil
import time
from pathlib import Path

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"

CITIES = {
    "Kolkata": (22.5726, 88.3639),
    "Delhi": (28.6139, 77.2090),
    "Lucknow": (26.8467, 80.9462),
    "Chennai": (13.0827, 80.2707),
    "Hyderabad": (17.3850, 78.4867),
    "Bengaluru": (12.9716, 77.5946),
    "Patna": (25.5941, 85.1376),
    "Gurugram": (28.4595, 77.0266),
    "Ahmedabad": (23.0225, 72.5714),
    "Visakhapatnam": (17.6868, 83.2185),
    "Jaipur": (26.9124, 75.7873),
    "Amritsar": (31.6340, 74.8723),
    "Thiruvananthapuram": (8.5241, 76.9366),
    "Amaravati": (16.5062, 80.6480),
    "Brajrajnagar": (21.8167, 83.9167),
    "Talcher": (20.9500, 85.2333),
    "Mumbai": (19.0760, 72.8777),
}

DAILY_WEATHER = [
    "temperature_2m_mean",
    "relative_humidity_2m_mean",
    "precipitation_sum",
    "wind_speed_10m_mean",
    "wind_direction_10m_dominant",
    "surface_pressure_mean",
]
HOURLY_WEATHER = ["boundary_layer_height"]


def download_pollution():
    import kagglehub

    source = Path(kagglehub.dataset_download("rohanrao/air-quality-data-in-india"))
    RAW.mkdir(parents=True, exist_ok=True)
    for name in ["city_day.csv", "station_day.csv", "stations.csv"]:
        shutil.copy(source / name, RAW / name)


def load_city_day(city="Kolkata"):
    if not (RAW / "city_day.csv").exists():
        download_pollution()
    frame = pd.read_csv(RAW / "city_day.csv", parse_dates=["Date"])
    frame = frame[frame["City"] == city].drop(columns="City").set_index("Date").sort_index()
    return frame.asfreq("D")


def fetch_weather(city="Kolkata", start="2018-01-01", end="2020-07-01", refresh=False):
    path = RAW / f"weather_{city.lower()}.csv"
    if path.exists() and not refresh:
        return pd.read_csv(path, parse_dates=["date"], index_col="date")
    latitude, longitude = CITIES[city]
    for attempt in range(6):
        try:
            response = requests.get(
                "https://archive-api.open-meteo.com/v1/archive",
                params={
                    "latitude": latitude,
                    "longitude": longitude,
                    "start_date": start,
                    "end_date": end,
                    "daily": ",".join(DAILY_WEATHER),
                    "hourly": ",".join(HOURLY_WEATHER),
                    "timezone": "Asia/Kolkata",
                },
                timeout=120,
            )
        except requests.exceptions.Timeout:
            time.sleep(30)
            continue
        if response.status_code != 429:
            break
        time.sleep(65)
    response.raise_for_status()
    payload = response.json()
    daily = pd.DataFrame(payload["daily"]).rename(columns={"time": "date"})
    daily["date"] = pd.to_datetime(daily["date"])
    hourly = pd.DataFrame(payload["hourly"])
    hourly["date"] = pd.to_datetime(hourly["time"]).dt.normalize()
    blh = hourly.groupby("date")["boundary_layer_height"].agg(blh_mean="mean", blh_min="min")
    weather = daily.set_index("date").join(blh)
    weather.to_csv(path)
    return weather


def load_dataset(city="Kolkata"):
    pollution = load_city_day(city)
    weather = fetch_weather(city, start=str(pollution.index.min().date()), end=str(pollution.index.max().date()))
    return pollution.join(weather, how="left")


def load_cities(cities=None, pause=2.0):
    cities = cities or list(CITIES)
    frames = {}
    for city in cities:
        cached = (RAW / f"weather_{city.lower()}.csv").exists()
        frames[city] = load_dataset(city)
        if not cached:
            time.sleep(pause)
    return pd.concat(frames, names=["City", "Date"])
