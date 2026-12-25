import sys
from pathlib import Path

import altair as alt
import numpy as np
import pandas as pd
import streamlit as st

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from aqi.dashboard_data import load_dashboard_data
from aqi.evaluate import BANDS, LOCKDOWN, TEST_END, TEST_START, category

COLORS = {"Good": "#6a994e", "Satisfactory": "#a7c957", "Moderate": "#e9c46a", "Poor": "#f4a259", "Very poor": "#bc4b51", "Severe": "#5b2333"}
SERIES = {"observed": "#e76f51", "forecast": "#4a90c2", "persistence": "#9aa5b1"}

st.set_page_config(page_title="Kolkata air quality forecaster", layout="wide")


@st.cache_data(show_spinner="Preparing forecasts (first run downloads data and can take several minutes)...")
def get_data():
    return load_dashboard_data()


def band_layer(y_max):
    bands = pd.DataFrame([{"low": low, "high": min(high, y_max), "category": name} for low, high, name in BANDS if low < y_max])
    return alt.Chart(bands).mark_rect(opacity=0.12).encode(
        y=alt.Y("low:Q"), y2="high:Q",
        color=alt.Color("category:N", scale=alt.Scale(domain=list(COLORS), range=list(COLORS.values())), legend=alt.Legend(title="CPCB category", orient="bottom", symbolOpacity=0.9)),
    )


def badge(label, value):
    if value is None or np.isnan(value):
        return f"**{label}**  \nno data"
    name = str(category(pd.Series([value])).iloc[0])
    return f"**{label}**  \n<span style='font-size:1.9rem;font-weight:600'>{value:.0f}</span> µg/m³  \n<span style='background:{COLORS[name]};color:{'white' if name in ('Very poor', 'Severe') else 'black'};padding:2px 8px;border-radius:6px'>{name}</span>"


def error_table(frame, start, end):
    window = frame[(frame["Date"] >= start) & (frame["Date"] <= end)].dropna(subset=["observed", "forecast", "persistence"])
    table = window.groupby("City").apply(lambda g: pd.Series({
        "days": len(g),
        "model MAE": (g["forecast"] - g["observed"]).abs().mean(),
        "persistence MAE": (g["persistence"] - g["observed"]).abs().mean(),
    }), include_groups=False)
    table["improvement"] = 1 - table["model MAE"] / table["persistence MAE"]
    return table.sort_values("improvement", ascending=False)


tables = get_data()
forecasts, counterfactuals = tables["forecasts"], tables["counterfactuals"]

st.title("Kolkata air quality forecaster")
st.caption(
    "Day-ahead PM2.5 forecasts from one LightGBM model trained on 17 Indian cities, replayed over July 2019 – July 2020 "
    "with monthly walk-forward retraining: every forecast uses only data available the evening before. "
    "Data: CPCB via Kaggle (Air Quality Data in India 2015–2020) and Open-Meteo historical weather."
)

with st.sidebar:
    st.header("Settings")
    cities = sorted(forecasts["City"].unique(), key=lambda c: (c != "Kolkata", c))
    city = st.selectbox("City", cities)
    city_frame = forecasts[forecasts["City"] == city].set_index("Date").sort_index()
    target_day = st.slider(
        "Forecast for", min_value=city_frame.index.min().date(), max_value=city_frame.index.max().date(),
        value=pd.Timestamp("2019-12-15").date(), format="D MMM YYYY",
    )
    history = st.slider("Days of history in the chart", 30, 180, 90, step=15)

target_day = pd.Timestamp(target_day)
forecast_tab, accuracy_tab, lockdown_tab = st.tabs(["Forecast", "Accuracy", "2020 lockdown"])

with forecast_tab:
    row = city_frame.loc[target_day] if target_day in city_frame.index else None
    columns = st.columns([1.1, 1, 1, 1.2])
    if row is None:
        st.warning("No forecast for this day.")
    else:
        columns[0].markdown(badge(f"Forecast, {target_day:%d %b %Y}", row["forecast"]), unsafe_allow_html=True)
        columns[1].markdown(badge("Persistence", row["persistence"]), unsafe_allow_html=True)
        columns[2].markdown(badge("Observed", row["observed"]), unsafe_allow_html=True)
        if not np.isnan(row["observed"]):
            columns[3].markdown(f"**Error (forecast − observed)**  \nmodel <span style='font-size:1.5rem;font-weight:600'>{row['forecast'] - row['observed']:+.0f}</span>  \npersistence <span style='font-size:1.5rem;font-weight:600'>{row['persistence'] - row['observed']:+.0f}</span>", unsafe_allow_html=True)

    window = city_frame.loc[target_day - pd.Timedelta(days=history):target_day, ["observed", "forecast", "persistence"]].reset_index()
    long = window.melt("Date", var_name="series", value_name="pm25").dropna()
    y_max = float(long["pm25"].max() * 1.1) if len(long) else 100.0
    lines = alt.Chart(long).mark_line(strokeWidth=1.8).encode(
        x=alt.X("Date:T", title=None),
        y=alt.Y("pm25:Q", title="PM2.5 (µg/m³)", scale=alt.Scale(domain=[0, y_max])),
        color=alt.Color("series:N", scale=alt.Scale(domain=list(SERIES), range=list(SERIES.values())), legend=alt.Legend(title=None, orient="top")),
        strokeDash=alt.StrokeDash("series:N", scale=alt.Scale(domain=list(SERIES), range=[[1, 0], [1, 0], [4, 3]]), legend=None),
        tooltip=[alt.Tooltip("Date:T", format="%d %b %Y"), "series:N", alt.Tooltip("pm25:Q", title="PM2.5", format=".1f")],
    )
    marker = alt.Chart(pd.DataFrame({"Date": [target_day]})).mark_rule(color="#c46b3c", strokeDash=[2, 2]).encode(x="Date:T")
    st.altair_chart(alt.layer(band_layer(y_max), lines, marker).properties(height=380).resolve_scale(color="independent"), width="stretch")

with accuracy_tab:
    st.markdown("Mean absolute error (µg/m³) of the model and of persistence. A positive improvement means the model beat persistence.")
    periods = {
        "Winter test period (1 Jul 2019 – 24 Mar 2020)": (TEST_START, TEST_END),
        "Lockdown period (25 Mar – 1 Jul 2020)": (LOCKDOWN, pd.Timestamp("2020-07-01")),
    }
    period = st.radio("Period", list(periods), horizontal=True)
    table = error_table(forecasts, *periods[period])
    beat = int((table["improvement"] > 0).sum())
    st.markdown(f"The model beats persistence in **{beat} of {len(table)} cities** in this period.")
    st.dataframe(
        table.style.format({"days": "{:.0f}", "model MAE": "{:.2f}", "persistence MAE": "{:.2f}", "improvement": "{:+.1%}"})
        .apply(lambda r: ["font-weight: bold; background-color: #e8f1f7" if r.name == city else "" for _ in r], axis=1),
        width="stretch", height=640,
    )

with lockdown_tab:
    st.markdown(
        "A model trained on data **before** 25 March 2020 predicts each pollutant from the weather and the season alone. "
        "Its prediction for 2020 is what pollution would have been with normal emissions; the gap to the observed values estimates the lockdown effect. "
        "Part 3 of the analysis shows that this method also finds a drop in a year without a lockdown for PM2.5 (a median of −20% across cities in 2019), so treat these numbers as upper bounds."
    )
    pollutant = st.radio("Pollutant", ["NO2", "PM2.5"], horizontal=True, format_func=lambda p: "NO₂ (traffic)" if p == "NO2" else p)
    cf = counterfactuals[(counterfactuals["City"] == city) & (counterfactuals["pollutant"] == pollutant)].set_index("Date").sort_index()
    if cf.empty:
        st.info("Not enough training data for this city.")
    else:
        during = cf.loc[LOCKDOWN:].dropna()
        change = during["observed"].mean() / during["expected"].mean() - 1
        st.metric(f"{pollutant} during the lockdown, compared with the counterfactual", f"{change:+.0%}")
        smooth = cf[["observed", "expected"]].rolling(7, min_periods=4).mean().reset_index().melt("Date", var_name="series", value_name="value").dropna()
        chart = alt.Chart(smooth).mark_line(strokeWidth=2).encode(
            x=alt.X("Date:T", title=None),
            y=alt.Y("value:Q", title=f"{pollutant} (µg/m³, 7-day mean)"),
            color=alt.Color("series:N", scale=alt.Scale(domain=["observed", "expected"], range=["#4a90c2", "#e76f51"]), legend=alt.Legend(title=None, orient="top", labelLimit=300, labelExpr="datum.label == 'expected' ? 'counterfactual (no lockdown)' : 'observed'")),
            strokeDash=alt.StrokeDash("series:N", scale=alt.Scale(domain=["observed", "expected"], range=[[1, 0], [5, 3]]), legend=None),
        )
        rule = alt.Chart(pd.DataFrame({"Date": [LOCKDOWN]})).mark_rule(color="#9aa5b1").encode(x="Date:T")
        label = alt.Chart(pd.DataFrame({"Date": [LOCKDOWN], "text": ["lockdown begins"]})).mark_text(align="left", dx=4, dy=-150, color="#9aa5b1").encode(x="Date:T", text="text:N")
        st.altair_chart(alt.layer(chart, rule, label).properties(height=380), width="stretch")
