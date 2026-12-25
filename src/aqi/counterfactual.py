import numpy as np
import pandas as pd

from aqi.features import WEATHER


def weather_features(data):
    features = pd.DataFrame(index=data.index)
    for col in WEATHER:
        features[col] = data[col]
        features[f"{col}_lag1"] = data[col].shift(1)
    features["rain_3d"] = data["precipitation_sum"].rolling(3, min_periods=1).sum()
    features["wind_dir_sin"] = np.sin(np.deg2rad(data["wind_direction_10m_dominant"]))
    features["wind_dir_cos"] = np.cos(np.deg2rad(data["wind_direction_10m_dominant"]))
    features["doy_sin"] = np.sin(2 * np.pi * data.index.day_of_year / 365.25)
    features["doy_cos"] = np.cos(2 * np.pi * data.index.day_of_year / 365.25)
    features["weekday"] = data.index.day_of_week
    return features


def counterfactual(make_model, data, pollutant, train_end, start, end, min_train_days=250):
    X = weather_features(data)
    y = data[pollutant]
    train = (X.index < train_end) & y.notna()
    if train.sum() < min_train_days:
        return None
    model = make_model().fit(X[train], y[train])
    window = X.loc[start:end]
    return pd.Series(model.predict(window), index=window.index).clip(lower=0)


def effect(observed, expected, min_days=30):
    frame = pd.DataFrame({"observed": observed, "expected": expected}).dropna()
    if len(frame) < min_days:
        return np.nan, len(frame)
    return frame["observed"].mean() / frame["expected"].mean() - 1, len(frame)
