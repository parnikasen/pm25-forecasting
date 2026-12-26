import time

import numpy as np
import pandas as pd
import requests

from aqi.data import CITIES, RAW

RESOURCE = "https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69"
SAMPLE_KEY = "579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b"
CONC = [0, 30, 60, 90, 120, 250, 380]
INDEX = [0, 50, 100, 200, 300, 400, 500]
SNAPSHOTS = RAW / "cpcb_snapshots.csv"


def to_concentration(index):
    return np.interp(np.asarray(index, dtype=float), INDEX, CONC)


def city_records(city, key=SAMPLE_KEY):
    records, offset = [], 0
    while True:
        params = {"api-key": key, "format": "json", "limit": 10, "offset": offset, "filters[city]": city, "filters[pollutant_id]": "PM2.5"}
        for attempt in range(4):
            try:
                response = requests.get(RESOURCE, params=params, timeout=30, headers={"User-Agent": "curl/8.0"})
                response.raise_for_status()
                break
            except requests.RequestException:
                time.sleep(2 * (attempt + 1))
        else:
            return records
        page = response.json().get("records", [])
        records += page
        if len(page) < 10:
            return records
        offset += 10


def snapshot():
    rows = []
    for city in CITIES:
        for r in city_records(city):
            if r.get("avg_value") in (None, "", "NA"):
                continue
            rows.append({"city": city, "station": r["station"], "updated": pd.to_datetime(r["last_update"], format="%d-%m-%Y %H:%M:%S"), "index": float(r["avg_value"])})
    frame = pd.DataFrame(rows)
    if frame.empty:
        return frame
    frame["pm25"] = to_concentration(frame["index"])
    newest = frame.groupby("city")["updated"].transform("max")
    frame = frame[frame["updated"] >= newest - pd.Timedelta(hours=3)]
    old = pd.read_csv(SNAPSHOTS, parse_dates=["updated"]) if SNAPSHOTS.exists() else pd.DataFrame()
    pd.concat([old, frame]).drop_duplicates(["city", "station", "updated"]).to_csv(SNAPSHOTS, index=False)
    return frame


def city_now(frame):
    out = []
    for city, group in frame.groupby("city"):
        values = group["pm25"]
        median = values.median()
        kept = values[(values >= median / 3) & (values <= median * 3)]
        out.append({"city": city, "updated": group["updated"].max(), "pm25": kept.mean(), "stations": len(kept)})
    return pd.DataFrame(out).set_index("city")


if __name__ == "__main__":
    frame = snapshot()
    print(city_now(frame).round(1).to_string())
