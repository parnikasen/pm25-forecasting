import itertools

import lightgbm as lgb
import numpy as np
import pandas as pd

from aqi.combined import WEATHER_COLS, load_combined
from aqi.data import CITIES
from aqi.evaluate import BANDS
from aqi.features import build_log_features
from pathlib import Path

DIWALI = pd.to_datetime([
    "2015-11-11", "2016-10-30", "2017-10-19", "2018-11-07", "2019-10-27", "2020-11-14",
    "2021-11-04", "2022-10-24", "2023-11-12", "2024-10-31", "2025-10-20", "2026-11-08",
])
VALID = (pd.Timestamp("2025-10-01"), pd.Timestamp("2026-03-31"))
CITY_CODE = {city: i for i, city in enumerate(CITIES)}


def reliable(data):
    data = data.copy()
    data.loc[data["pm25_coverage"].fillna(0) < 50, "PM2.5"] = np.nan
    return data


def city_features(frame, city, horizon):
    X, _ = build_log_features(frame, CITIES[city][0])
    keep = [c for c in X.columns if c.startswith("pm25_") or c.endswith("_today") or c == "latitude"]
    X = X[keep].copy()
    target_day = X.index + pd.Timedelta(days=horizon)
    for col in WEATHER_COLS:
        if col == "wind_direction_10m_dominant":
            continue
        X[f"{col}_target"] = frame[col].shift(-horizon)
    direction = np.deg2rad(frame["wind_direction_10m_dominant"].shift(-horizon))
    X["wind_dir_sin_target"] = np.sin(direction)
    X["wind_dir_cos_target"] = np.cos(direction)
    X["doy_sin"] = np.sin(2 * np.pi * target_day.day_of_year / 365.25)
    X["doy_cos"] = np.cos(2 * np.pi * target_day.day_of_year / 365.25)
    X["weekday"] = target_day.day_of_week
    gap = np.min(np.abs(target_day.to_numpy()[:, None] - DIWALI.to_numpy()[None, :]), axis=1) / np.timedelta64(1, "D")
    X["diwali_window"] = np.where(gap <= 3, 3 - gap + 1, 0)
    X["city"] = CITY_CODE[city]
    for col in ["PM2.5", "PM10", "NO2", "CO"]:
        X[f"cams_{col.lower()}"] = np.log1p(frame[f"cams_{col}"].clip(lower=0))
    X["horizon"] = horizon
    y = np.log1p(frame["PM2.5"].clip(lower=0)).shift(-horizon)
    return X, y


def dataset(data, horizons=(1,)):
    parts_X, parts_y = [], []
    for city in CITIES:
        frame = data.loc[city]
        for h in horizons:
            X, y = city_features(frame, city, h)
            X.index = pd.MultiIndex.from_arrays([[city] * len(X), X.index, [h] * len(X)], names=["City", "Date", "Horizon"])
            y.index = X.index
            parts_X.append(X)
            parts_y.append(y)
    return pd.concat(parts_X), pd.concat(parts_y)


FEATURE_SETS = {
    "current live": lambda cols: [c for c in cols if c.startswith("pm25_") or c.endswith("_today") or c in ("latitude", "doy_sin", "doy_cos", "weekday") or c.startswith("cams_") or (c.endswith("_target") and not c.startswith("wind_dir"))],
    "+ city": lambda cols: FEATURE_SETS["current live"](cols) + ["city"],
    "+ city + Diwali": lambda cols: FEATURE_SETS["current live"](cols) + ["city", "diwali_window"],
    "+ city + Diwali + target wind direction": lambda cols: FEATURE_SETS["current live"](cols) + ["city", "diwali_window", "wind_dir_sin_target", "wind_dir_cos_target"],
}

BASE_PARAMS = dict(
    n_estimators=300, learning_rate=0.03, num_leaves=15, min_child_samples=20,
    subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0,
    random_state=42, deterministic=True, force_row_wise=True, n_jobs=1, verbose=-1,
)


def fit_predict(X, y, train, test, columns, params=None, weights=None):
    anchor = X["pm25_lag0"]
    usable = train & y.notna().to_numpy() & anchor.notna().to_numpy()
    model = lgb.LGBMRegressor(**{**BASE_PARAMS, **(params or {})})
    categorical = ["city"] if "city" in columns else "auto"
    model.fit(X.loc[usable, columns], (y - anchor)[usable], sample_weight=None if weights is None else weights[usable], categorical_feature=categorical)
    return np.expm1(model.predict(X.loc[test, columns]) + anchor[test].to_numpy()), model


def band(values):
    return np.searchsorted([b[1] for b in BANDS], values, side="left")


def score(pred, actual, cities):
    error = np.abs(pred - actual)
    k = cities == "Kolkata"
    return {"error": error.mean(), "right_category": (band(pred) == band(actual)).mean(), "bias": (pred - actual).mean(), "kolkata_error": error[k].mean(), "points": len(actual)}


def split(X, y, start, end):
    dates = X.index.get_level_values("Date")
    target = dates + pd.to_timedelta(X.index.get_level_values("Horizon"), unit="D")
    train = np.asarray(target < start)
    test = np.asarray((target >= start) & (target <= end)) & y.notna().to_numpy() & X["pm25_lag0"].notna().to_numpy()
    return train, test


def experiment_features(X, y):
    train, test = split(X, y, *VALID)
    actual = np.expm1(y[test].to_numpy())
    cities = X.index.get_level_values("City")[test]
    rows = {"same as today": score(np.expm1(X.loc[test, "pm25_lag0"].to_numpy()), actual, cities)}
    for name, pick in FEATURE_SETS.items():
        pred, _ = fit_predict(X, y, train, test, pick(list(X.columns)))
        rows[name] = score(pred, actual, cities)
    return pd.DataFrame(rows).T


def experiment_params(X, y, columns):
    train, test = split(X, y, *VALID)
    actual = np.expm1(y[test].to_numpy())
    cities = X.index.get_level_values("City")[test]
    grid = {"num_leaves": [15, 31, 63], "learning_rate": [0.03, 0.06], "n_estimators": [300, 800], "min_child_samples": [20, 60]}
    rows = []
    for values in itertools.product(*grid.values()):
        params = dict(zip(grid, values))
        pred, _ = fit_predict(X, y, train, test, columns, params)
        rows.append({**params, **score(pred, actual, cities)})
    return pd.DataFrame(rows).sort_values("error")


BEST_FEATURES = "+ city + Diwali + target wind direction"
BEST_PARAMS = {"num_leaves": 15, "learning_rate": 0.03, "n_estimators": 800, "min_child_samples": 60}


def by_horizon(X, y, train, test, columns, joint):
    horizons = X.index.get_level_values("Horizon")
    pred = np.full(len(X), np.nan)
    if joint:
        pred[test], _ = fit_predict(X, y, train, test, columns + ["horizon"], BEST_PARAMS)
    else:
        for h in sorted(set(horizons)):
            mask = np.asarray(horizons == h)
            pred[test & mask], _ = fit_predict(X, y, train & mask, test & mask, columns, BEST_PARAMS)
    return pred


def horizon_table(X, y, start, end, extra=None):
    train, test = split(X, y, start, end)
    actual = np.expm1(y.to_numpy())
    cities = X.index.get_level_values("City")
    horizons = X.index.get_level_values("Horizon")
    columns = FEATURE_SETS[BEST_FEATURES](list(X.columns))
    preds = {"same as today": np.expm1(X["pm25_lag0"].to_numpy())}
    preds["separate models"] = by_horizon(X, y, train, test, columns, joint=False)
    preds["one shared model"] = by_horizon(X, y, train, test, columns, joint=True)
    if extra:
        preds.update(extra(X, y, train, test))
    rows = []
    for h in sorted(set(horizons)):
        mask = test & np.asarray(horizons == h)
        for name, pred in preds.items():
            m = mask & ~np.isnan(pred)
            rows.append({"days ahead": h, "model": name, **score(pred[m], actual[m], cities[m])})
    return pd.DataFrame(rows).set_index(["days ahead", "model"])


def previous_live(X, y, train, test):
    horizons = X.index.get_level_values("Horizon")
    one = np.asarray(horizons == 1)
    pred = np.full(len(X), np.nan)
    pred[test & one], _ = fit_predict(X, y, train & one, test & one, FEATURE_SETS["current live"](list(X.columns)))
    return {"previous live model": pred}


def final_window(days=60):
    end = pd.Timestamp.now().normalize() - pd.Timedelta(days=1)
    return end - pd.Timedelta(days=days - 1), end


if __name__ == "__main__":
    pd.set_option("display.width", 220)
    data = reliable(load_combined())
    X, y = dataset(data, horizons=(1, 2, 3))
    start, end = final_window()
    print("Final test:", start.date(), "to", end.date())
    table = horizon_table(X, y, start, end, extra=previous_live).drop(index="one shared model", level="model")
    print(table.round(3).to_string())
    table.round(3).reset_index().to_json(Path(__file__).resolve().parents[2] / "data" / "processed" / "final_test.json", orient="records")
