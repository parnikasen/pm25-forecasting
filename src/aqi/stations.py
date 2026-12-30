import os
import time

import pandas as pd
import requests

from aqi.data import CITIES, RAW, ROOT

API = "https://api.openaq.org/v3"
PM25 = 2


def api_key():
    if os.environ.get("OPENAQ_API_KEY"):
        return os.environ["OPENAQ_API_KEY"].strip()
    for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
        if line.startswith("OPENAQ_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError("OPENAQ_API_KEY missing from the environment and .env")


def get(path, params, key):
    for _ in range(8):
        response = requests.get(f"{API}{path}", params=params, headers={"X-API-Key": key}, timeout=120)
        if response.status_code == 429:
            time.sleep(int(response.headers.get("x-ratelimit-reset", 60)) + 1)
            continue
        if response.status_code >= 500:
            time.sleep(10)
            continue
        response.raise_for_status()
        remaining = int(response.headers.get("x-ratelimit-remaining", 10))
        if remaining < 3:
            time.sleep(int(response.headers.get("x-ratelimit-reset", 60)) + 1)
        return response.json()
    raise RuntimeError(f"Gave up on {path}")


def city_sensors(key):
    rows = []
    for city, (lat, lon) in CITIES.items():
        payload = get("/locations", {"coordinates": f"{lat},{lon}", "radius": 25000, "parameters_id": PM25, "limit": 1000}, key)
        for loc in payload["results"]:
            for sensor in loc["sensors"]:
                if sensor["parameter"]["id"] != PM25:
                    continue
                rows.append({
                    "city": city, "location_id": loc["id"], "location": loc["name"], "provider": (loc.get("provider") or {}).get("name"),
                    "sensor_id": sensor["id"],
                    "lat": (loc.get("coordinates") or {}).get("latitude"), "lon": (loc.get("coordinates") or {}).get("longitude"),
                    "first": (loc.get("datetimeFirst") or {}).get("utc"), "last": (loc.get("datetimeLast") or {}).get("utc"),
                })
    frame = pd.DataFrame(rows)
    frame["first"] = pd.to_datetime(frame["first"], utc=True).dt.tz_localize(None)
    frame["last"] = pd.to_datetime(frame["last"], utc=True).dt.tz_localize(None)
    return frame


OFFICIAL = ("CPCB", "caaqm", "data.gov.in", "AirNow", "StateAir")
START = "2020-07-01"


def pick(sensors, per_city=15):
    official = sensors[sensors["provider"].fillna("").str.startswith(OFFICIAL) & (sensors["last"] >= START)].copy()
    official["span"] = official["last"].clip(upper=pd.Timestamp.now()) - official["first"].clip(lower=pd.Timestamp(START))
    official["place"] = official["lat"].round(3).astype(str) + "," + official["lon"].round(3).astype(str)
    official = official.sort_values("span", ascending=False).drop_duplicates(["city", "place"])
    return official.groupby("city").head(per_city)


def sensor_days(sensor_id, key, end, last_seen=None):
    path = RAW / "openaq" / f"sensor_{sensor_id}.csv"
    cached = pd.read_csv(path, parse_dates=["date"]) if path.exists() else None
    have = cached["date"].max() if cached is not None and len(cached) else None
    if have is not None and (have >= pd.Timestamp(end) or (last_seen is not None and pd.Timestamp(last_seen) < have)):
        return cached
    start = START if have is None else (have - pd.Timedelta(days=5)).strftime("%Y-%m-%d")
    rows, page = [], 1
    while True:
        payload = get(f"/sensors/{sensor_id}/days", {"date_from": start, "date_to": end, "limit": 1000, "page": page}, key)
        for r in payload["results"]:
            rows.append({"date": r["period"]["datetimeFrom"]["local"][:10], "value": r["value"], "complete": (r.get("coverage") or {}).get("percentComplete")})
        if len(payload["results"]) < 1000:
            break
        page += 1
    fresh = pd.DataFrame(rows, columns=["date", "value", "complete"])
    fresh["date"] = pd.to_datetime(fresh["date"])
    frame = fresh if cached is None else pd.concat([cached[cached["date"] < pd.Timestamp(start)], fresh])
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(path, index=False)
    return frame


def city_daily(chosen, key, end):
    parts = []
    for row in chosen.itertuples():
        days = sensor_days(int(row.sensor_id), key, end, None if pd.isna(row.last) else row.last)
        enough = (days["complete"].fillna(0) >= 50) | ((days["date"] >= pd.Timestamp(end) - pd.Timedelta(days=3)) & (days["complete"].fillna(0) >= 10))
        days = days[enough & days["value"].between(1, 999)]
        parts.append(days.assign(city=row.city, sensor_id=row.sensor_id))
    data = pd.concat(parts)
    median = data.groupby(["city", "date"])["value"].transform("median")
    data = data[(data["value"] >= median / 3) & (data["value"] <= median * 3)]
    daily = data.groupby(["city", "date"]).agg(pm25=("value", "mean"), stations=("value", "size"), coverage=("complete", "mean")).reset_index()
    return daily


def load_station_pm25(end=None, refresh_sensors=False):
    key = api_key()
    path = RAW / "openaq_sensors.csv"
    sensors = city_sensors(key) if refresh_sensors or not path.exists() else pd.read_csv(path, parse_dates=["first", "last"])
    if "lat" not in sensors:
        sensors = city_sensors(key)
    sensors.to_csv(path, index=False)
    end = end or (pd.Timestamp.now(tz="Asia/Kolkata").normalize().tz_localize(None) - pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    daily = city_daily(pick(sensors), key, end)
    daily.to_csv(RAW / "openaq_city_daily.csv", index=False)
    return daily


if __name__ == "__main__":
    daily = load_station_pm25()
    table = daily.assign(year=daily["date"].dt.year).pivot_table(index="city", columns="year", values="pm25", aggfunc="count").fillna(0).astype(int)
    print(table.reindex(list(CITIES)).to_string())
    delhi = daily[(daily.city == "Delhi")].set_index("date")
    print(delhi.loc["2026-11-05":"2026-11-11"].round(0).to_string())
