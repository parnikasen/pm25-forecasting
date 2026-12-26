import json

import numpy as np
import pandas as pd

from aqi.data import CITIES, ROOT, load_cities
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


def pooled():
    Xs, ys = build_pooled(load_cities(), CITIES)
    Xr, yr = build_pooled(load_recent(), CITIES)
    return Xs, ys, Xr, yr


def combined(Xs, ys, Xr, yr):
    X = pd.concat([Xs.assign(cams=0), Xr.assign(cams=1)])
    y = pd.concat([ys, yr])
    return X, y


def compare(holdout_days=60):
    Xs, ys, Xr, yr = pooled()
    columns = columns_for(Xs)
    dates = Xr.index.get_level_values("Date")
    cutoff = dates.max() - pd.Timedelta(days=holdout_days)
    train = dates < cutoff
    test = (dates >= cutoff) & yr.notna().to_numpy() & Xr["pm25_lag0"].notna().to_numpy()
    actual = np.expm1(yr[test].to_numpy())
    X_test = Xr[test]
    Xc, yc = combined(Xs, ys, Xr[train], yr[train])
    predictions = {
        "Same as today": np.expm1(X_test["pm25_lag0"].to_numpy()),
        "Station data only (current)": predict(fit(Xs, ys, columns), X_test, columns),
        "Station + recent data": predict(fit(Xc, yc, columns + ["cams"]), X_test.assign(cams=1), columns + ["cams"]),
        "Recent data only": predict(fit(Xr[train], yr[train], columns), X_test, columns),
    }
    cities = X_test.index.get_level_values("City")
    rows = []
    for name, pred in predictions.items():
        error = np.abs(pred - actual)
        hits = band(pred) == band(actual)
        kolkata = cities == "Kolkata"
        rows.append({
            "model": name,
            "error": error.mean(),
            "right_category": hits.mean(),
            "kolkata_error": error[kolkata].mean(),
            "kolkata_right_category": hits[kolkata].mean(),
        })
    table = pd.DataFrame(rows).set_index("model")
    return table, {"start": cutoff + pd.Timedelta(days=1), "end": dates.max() + pd.Timedelta(days=1), "points": int(test.sum())}


if __name__ == "__main__":
    table, info = compare()
    print(info)
    print(table.round(3).to_string())
    payload = {
        "start": info["start"].strftime("%Y-%m-%d"), "end": (info["end"] - pd.Timedelta(days=1)).strftime("%Y-%m-%d"), "points": info["points"],
        "rows": [{"model": m, **{k: round(float(v), 3) for k, v in r.items()}} for m, r in table.iterrows()],
    }
    (ROOT / "web" / "public" / "data" / "model_check.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
