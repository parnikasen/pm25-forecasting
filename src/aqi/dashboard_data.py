import pandas as pd

from aqi.counterfactual import counterfactual
from aqi.data import CITIES, ROOT, load_cities
from aqi.evaluate import LOCKDOWN, TEST_START, walk_forward_pooled
from aqi.features import build_pooled, feature_groups
from aqi.models import lightgbm

PROCESSED = ROOT / "data" / "processed"
END = pd.Timestamp("2020-07-01")


def build_forecasts(data):
    X, y = build_pooled(data, CITIES)
    groups = feature_groups(X.columns)
    columns = groups["pollution"] + groups["calendar"] + groups["weather today"] + ["latitude"]
    forecast = walk_forward_pooled(lightgbm, X[columns], y, X["pm25_lag0"], test_city=None, start=TEST_START, end=END)
    observed = data["PM2.5"]
    persistence = observed.groupby(level="City").transform(lambda s: s.ffill().shift(1))
    frame = pd.DataFrame({"observed": observed, "persistence": persistence}).join(forecast.rename("forecast"), how="inner")
    return frame.reset_index()


def build_counterfactuals(data):
    frames = []
    for city in CITIES:
        city_data = data.loc[city]
        for pollutant in ["PM2.5", "NO2"]:
            expected = counterfactual(lightgbm, city_data, pollutant, LOCKDOWN, "2020-01-01", END)
            if expected is None:
                continue
            frames.append(pd.DataFrame({
                "City": city, "pollutant": pollutant, "Date": expected.index,
                "observed": city_data.loc[expected.index, pollutant].to_numpy(), "expected": expected.to_numpy(),
            }))
    return pd.concat(frames, ignore_index=True)


def load_dashboard_data(refresh=False):
    paths = {"forecasts": PROCESSED / "forecasts.csv", "counterfactuals": PROCESSED / "counterfactuals.csv"}
    if refresh or not all(path.exists() for path in paths.values()):
        data = load_cities()
        PROCESSED.mkdir(parents=True, exist_ok=True)
        build_forecasts(data).to_csv(paths["forecasts"], index=False)
        build_counterfactuals(data).to_csv(paths["counterfactuals"], index=False)
    return {name: pd.read_csv(path, parse_dates=["Date"]) for name, path in paths.items()}


if __name__ == "__main__":
    tables = load_dashboard_data(refresh=True)
    for name, table in tables.items():
        print(name, table.shape)
