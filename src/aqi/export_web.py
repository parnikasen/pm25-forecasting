import json
import math

import pandas as pd

from aqi.counterfactual import counterfactual, effect
from aqi.dashboard_data import END, load_dashboard_data
from aqi.data import CITIES, ROOT, load_cities
from aqi.evaluate import LOCKDOWN, TEST_END, TEST_START
from aqi.models import lightgbm

OUT = ROOT / "web" / "public" / "data"


def clean(values, digits=1):
    return [None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), digits) for v in values]


def city_series(forecasts):
    cities = []
    for city, frame in forecasts.groupby("City"):
        frame = frame.set_index("Date").sort_index()
        winter = frame.loc[TEST_START:TEST_END].dropna(subset=["observed", "forecast", "persistence"])
        lockdown = frame.loc[LOCKDOWN:END].dropna(subset=["observed", "forecast", "persistence"])
        cities.append({
            "name": city,
            "lat": CITIES[city][0],
            "lon": CITIES[city][1],
            "start": frame.index.min().strftime("%Y-%m-%d"),
            "observed": clean(frame["observed"]),
            "forecast": clean(frame["forecast"]),
            "persistence": clean(frame["persistence"]),
            "accuracy": {
                period: {
                    "days": len(part),
                    "model": round((part["forecast"] - part["observed"]).abs().mean(), 2),
                    "persistence": round((part["persistence"] - part["observed"]).abs().mean(), 2),
                    "bias": round((part["forecast"] - part["observed"]).mean(), 2),
                }
                for period, part in [("winter", winter), ("lockdown", lockdown)]
            },
        })
    return cities


def lockdown_effects(data):
    rows = []
    for city in CITIES:
        frame = data.loc[city]
        for pollutant in ["PM2.5", "NO2"]:
            placebo = counterfactual(lightgbm, frame, pollutant, "2019-03-25", "2019-03-25", "2019-07-01")
            lockdown = counterfactual(lightgbm, frame, pollutant, LOCKDOWN, LOCKDOWN, END)
            if placebo is None or lockdown is None:
                continue
            placebo_effect, _ = effect(frame[pollutant], placebo)
            lockdown_effect, days = effect(frame[pollutant], lockdown)
            if math.isnan(placebo_effect) or math.isnan(lockdown_effect):
                continue
            rows.append({"city": city, "pollutant": pollutant, "placebo": round(placebo_effect, 3), "lockdown": round(lockdown_effect, 3), "days": days})
    return rows


def main():
    tables = load_dashboard_data()
    forecasts, counterfactuals = tables["forecasts"], tables["counterfactuals"]
    start = forecasts["Date"].min()
    dates = pd.date_range(start, forecasts["Date"].max(), freq="D")
    forecasts = forecasts.set_index(["City", "Date"]).groupby(level="City", group_keys=False).apply(
        lambda f: f.droplevel("City").reindex(dates).rename_axis("Date").assign(City=f.index.get_level_values("City")[0])
    ).reset_index()
    cf_dates = pd.date_range(counterfactuals["Date"].min(), counterfactuals["Date"].max(), freq="D")
    cf = []
    for (city, pollutant), frame in counterfactuals.groupby(["City", "pollutant"]):
        frame = frame.set_index("Date").reindex(cf_dates)
        cf.append({"city": city, "pollutant": pollutant, "observed": clean(frame["observed"]), "expected": clean(frame["expected"])})
    OUT.mkdir(parents=True, exist_ok=True)
    payload = {
        "dates": {"start": dates[0].strftime("%Y-%m-%d"), "end": dates[-1].strftime("%Y-%m-%d")},
        "periods": {"winter": [TEST_START.strftime("%Y-%m-%d"), TEST_END.strftime("%Y-%m-%d")], "lockdown": [LOCKDOWN.strftime("%Y-%m-%d"), END.strftime("%Y-%m-%d")]},
        "cities": city_series(forecasts),
    }
    (OUT / "forecasts.json").write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    lockdown = {
        "dates": {"start": cf_dates[0].strftime("%Y-%m-%d"), "end": cf_dates[-1].strftime("%Y-%m-%d")},
        "series": cf,
        "effects": lockdown_effects(load_cities()),
    }
    (OUT / "lockdown.json").write_text(json.dumps(lockdown, separators=(",", ":")), encoding="utf-8")
    for path in OUT.iterdir():
        print(path.name, round(path.stat().st_size / 1e3), "kB")


if __name__ == "__main__":
    main()
