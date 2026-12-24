import numpy as np
import pandas as pd

TARGET = "PM2.5"
POLLUTANTS = ["PM10", "NO2", "CO", "SO2", "O3"]
WEATHER = [
    "temperature_2m_mean",
    "relative_humidity_2m_mean",
    "precipitation_sum",
    "wind_speed_10m_mean",
    "surface_pressure_mean",
    "blh_mean",
    "blh_min",
]


def build_features(data, fill_limit=3):
    pm = data[TARGET].ffill(limit=fill_limit)
    features = pd.DataFrame(index=data.index)
    for lag in [0, 1, 2, 6]:
        features[f"pm25_lag{lag}"] = pm.shift(lag)
    for window in [3, 7, 14, 30]:
        features[f"pm25_mean{window}"] = pm.rolling(window, min_periods=window // 2 + 1).mean()
    features["pm25_std7"] = pm.rolling(7, min_periods=4).std()
    features["pm25_change1"] = pm - pm.shift(1)
    for col in POLLUTANTS:
        features[f"{col.lower()}_lag0"] = data[col].ffill(limit=fill_limit)
    for col in WEATHER:
        features[f"{col}_today"] = data[col]
        features[f"{col}_tomorrow"] = data[col].shift(-1)
    features["wind_dir_sin_today"] = np.sin(np.deg2rad(data["wind_direction_10m_dominant"]))
    features["wind_dir_cos_today"] = np.cos(np.deg2rad(data["wind_direction_10m_dominant"]))
    target_day = data.index + pd.Timedelta(days=1)
    features["doy_sin"] = np.sin(2 * np.pi * target_day.day_of_year / 365.25)
    features["doy_cos"] = np.cos(2 * np.pi * target_day.day_of_year / 365.25)
    features["weekday"] = target_day.day_of_week
    target = data[TARGET].shift(-1).rename("target")
    return features, target


def feature_groups(columns):
    groups = {
        "pollution": [c for c in columns if c.startswith(("pm25_", "pm10_", "no2_", "co_", "so2_", "o3_"))],
        "calendar": ["doy_sin", "doy_cos", "weekday"],
        "weather today": [c for c in columns if c.endswith("_today")],
        "weather tomorrow": [c for c in columns if c.endswith("_tomorrow")],
    }
    return groups
