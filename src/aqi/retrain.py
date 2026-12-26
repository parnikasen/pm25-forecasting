import json

import numpy as np
import pandas as pd

from aqi.data import CITIES, ROOT
from aqi.evaluate import BANDS
from aqi.features import build_pooled, feature_groups
from aqi.models import lightgbm
from aqi.recent import load_recent


def columns_for(X):
    groups = feature_groups(X.columns)
    return groups["pollution"] + groups["calendar"] + groups["weather today"] + ["latitude"]


def band(values):
    return np.searchsorted([b[1] for b in BANDS], values, side="left")


def fit(X, y, columns):
    anchor = X["pm25_lag0"]
    usable = y.notna() & anchor.notna()
    return lightgbm().fit(X.loc[usable, columns], (y - anchor)[usable])


def predict(model, X, columns):
    return np.expm1(model.predict(X[columns]) + X["pm25_lag0"].to_numpy())


def add_cams(X, data):
    for col in ["PM2.5", "PM10", "NO2", "CO"]:
        X[f"cams_{col.lower()}"] = np.log1p(data[f"cams_{col}"].clip(lower=0)).reindex(X.index).to_numpy()
    return X


def pooled_stations(data=None):
    from aqi.combined import load_combined
    data = (load_combined() if data is None else data).copy()
    data.loc[data["pm25_coverage"].fillna(0) < 50, "PM2.5"] = np.nan
    X, y = build_pooled(data, CITIES)
    return add_cams(X, data), y


def station_columns(X):
    groups = feature_groups(X.columns)
    base = [c for c in groups["pollution"] if c.startswith("pm25_")] + groups["calendar"] + groups["weather today"] + ["latitude"]
    cams = [c for c in X.columns if c.startswith("cams_")]
    return {
        "Stations": base,
        "Stations + CAMS": base + cams,
        "Stations + tomorrow's weather": base + groups["weather tomorrow"],
        "Stations + CAMS + tomorrow's weather": base + cams + groups["weather tomorrow"],
    }


def compare_stations(holdout_days=60):
    X, y = pooled_stations()
    dates = X.index.get_level_values("Date")
    cutoff = pd.Timestamp.now().normalize() - pd.Timedelta(days=holdout_days + 1)
    train = dates < cutoff
    test = (dates >= cutoff) & y.notna().to_numpy() & X["pm25_lag0"].notna().to_numpy()
    actual = np.expm1(y[test].to_numpy())
    X_test = X[test]
    predictions = {"Same as today": np.expm1(X_test["pm25_lag0"].to_numpy())}
    Xr, yr = build_pooled(load_recent(), CITIES)
    cams_cols = columns_for(Xr)
    rtrain = Xr.index.get_level_values("Date") < cutoff
    cams_model = fit(Xr[rtrain], yr[rtrain], cams_cols)
    aligned = Xr.reindex(X_test.index)
    ok = aligned["pm25_lag0"].notna().to_numpy()
    cams_pred = np.full(len(X_test), np.nan)
    cams_pred[ok] = predict(cams_model, aligned[ok], cams_cols)
    predictions["CAMS-trained (current live)"] = cams_pred
    for name, cols in station_columns(X).items():
        predictions[name] = predict(fit(X[train], y[train], cols), X_test, cols)
    cities = X_test.index.get_level_values("City")
    rows = []
    for name, pred in predictions.items():
        mask = ~np.isnan(pred)
        error = np.abs(pred - actual)[mask]
        hits = (band(pred[mask]) == band(actual[mask]))
        k = (cities == "Kolkata")[mask]
        rows.append({"model": name, "points": int(mask.sum()), "error": error.mean(), "right_category": hits.mean(), "bias": (pred - actual)[mask].mean(), "kolkata_error": error[k].mean(), "kolkata_right_category": hits[k].mean()})
    return pd.DataFrame(rows).set_index("model"), {"start": cutoff + pd.Timedelta(days=1), "end": dates[test].max() + pd.Timedelta(days=1), "points": int(test.sum())}


LIVE_MODEL = "Stations + CAMS + tomorrow's weather"


if __name__ == "__main__":
    table, info = compare_stations()
    print(info)
    print(table.round(3).to_string())
    payload = {
        "start": info["start"].strftime("%Y-%m-%d"), "end": info["end"].strftime("%Y-%m-%d"), "points": info["points"], "live_model": LIVE_MODEL,
        "rows": [{"model": m, **{k: round(float(v), 3) for k, v in r.items()}} for m, r in table.iterrows()],
    }
    (ROOT / "web" / "public" / "data" / "model_check.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
