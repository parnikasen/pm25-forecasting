import numpy as np
import pandas as pd

BANDS = [(0, 30, "Good"), (30, 60, "Satisfactory"), (60, 90, "Moderate"), (90, 120, "Poor"), (120, 250, "Very poor"), (250, np.inf, "Severe")]
TEST_START = pd.Timestamp("2019-07-01")
LOCKDOWN = pd.Timestamp("2020-03-25")
TEST_END = LOCKDOWN - pd.Timedelta(days=1)


def category(values):
    return pd.cut(values, [b[0] for b in BANDS] + [np.inf], labels=[b[2] for b in BANDS], include_lowest=True)


def scores(forecast, actual, start=TEST_START, end=TEST_END):
    frame = pd.DataFrame({"forecast": forecast, "actual": actual}).loc[start:end].dropna()
    error = frame["forecast"] - frame["actual"]
    return {
        "days": len(frame),
        "MAE": error.abs().mean(),
        "RMSE": float(np.sqrt((error ** 2).mean())),
        "bias": error.mean(),
        "category accuracy": float((category(frame["forecast"]) == category(frame["actual"])).mean()),
    }


def walk_forward(make_model, X, y, anchor=None, start=TEST_START, end=TEST_END):
    day = pd.Timedelta(days=1)
    origin_start, origin_end = start - day, end - day
    boundaries = [origin_start, *pd.date_range(origin_start + day, origin_end, freq="MS")]
    forecasts = []
    for i, month_start in enumerate(boundaries):
        if i + 1 < len(boundaries) and boundaries[i + 1] == month_start:
            continue
        month_end = boundaries[i + 1] - day if i + 1 < len(boundaries) else origin_end
        train_index = X.index[X.index < month_start]
        train_index = train_index[y.loc[train_index].notna()]
        target = y.loc[train_index] - (anchor.loc[train_index] if anchor is not None else 0)
        keep = target.notna()
        model = make_model().fit(X.loc[train_index][keep], target[keep])
        test_X = X.loc[month_start:month_end]
        prediction = pd.Series(model.predict(test_X), index=test_X.index)
        if anchor is not None:
            prediction = prediction + anchor.loc[test_X.index]
        forecasts.append(prediction.clip(lower=0))
    result = pd.concat(forecasts)
    return result.set_axis(result.index + day)


def walk_forward_pooled(make_model, X, y, anchor, test_city="Kolkata", train_cities=None, start=TEST_START, end=TEST_END):
    day = pd.Timedelta(days=1)
    dates = X.index.get_level_values("Date")
    cities = X.index.get_level_values("City")
    in_train = cities.isin(train_cities) if train_cities is not None else np.ones(len(X), dtype=bool)
    usable = in_train & y.notna().to_numpy() & anchor.notna().to_numpy()
    test_rows = cities == test_city if test_city else np.ones(len(X), dtype=bool)
    origin_start, origin_end = start - day, end - day
    boundaries = [origin_start, *pd.date_range(origin_start + day, origin_end, freq="MS")]
    forecasts = []
    for i, month_start in enumerate(boundaries):
        if i + 1 < len(boundaries) and boundaries[i + 1] == month_start:
            continue
        month_end = boundaries[i + 1] - day if i + 1 < len(boundaries) else origin_end
        train = usable & (dates < month_start)
        model = make_model().fit(X[train], (y - anchor)[train])
        test = test_rows & (dates >= month_start) & (dates <= month_end)
        prediction = np.expm1(model.predict(X[test]) + anchor[test].to_numpy())
        index = pd.MultiIndex.from_arrays([cities[test], dates[test] + day], names=["City", "Date"])
        series = pd.Series(prediction, index=index).clip(lower=0)
        forecasts.append(series.droplevel("City") if test_city else series)
    return pd.concat(forecasts)
