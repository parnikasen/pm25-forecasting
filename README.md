# Forecasting Kolkata's air quality

Can tomorrow's PM2.5 level in Kolkata be forecast more accurately than "tomorrow will be like today"? This project combines CPCB pollution measurements with weather reanalysis data, evaluates every forecast chronologically, and explains what drives the predictions.

## Status

| Part | Notebook | Status |
|---|---|---|
| 1 | [Exploration and baselines](notebooks/01_exploration_and_baselines.ipynb) | done |
| 2 | Feature engineering, ridge regression and LightGBM, SHAP | planned |
| 3 | The 2020 lockdown as a distribution shift | planned |
| 4 | Streamlit dashboard | planned |

## Findings so far

- PM2.5 follows a strong seasonal cycle: monthly means range from 22 µg/m³ (August) to 148 µg/m³ (January).
- It is highly persistent from day to day (lag-1 autocorrelation 0.93).
- Rain and a shallow night-time boundary layer go with high pollution (Spearman ρ ≈ −0.70).
- **Baseline to beat** (1 Jul 2019 – 24 Mar 2020): persistence, MAE 12.97 µg/m³, 65% of days in the correct CPCB category.

## Data

- **Pollution:** *Air Quality Data in India (2015–2020)* on Kaggle (`rohanrao/air-quality-data-in-india`), compiled from CPCB. Kolkata: 10 Apr 2018 – 1 Jul 2020, 7 WBPCB stations.
- **Weather:** [Open-Meteo historical weather API](https://open-meteo.com/en/docs/historical-weather-api) for 22.57° N, 88.36° E.

Both are downloaded automatically into `data/raw/` (not committed) the first time `aqi.data.load_dataset()` runs.

## Setup

```text
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m jupyter lab
```

## Layout

```text
notebooks/      analysis notebooks, saved with outputs
src/aqi/        data loading and (later) features and models
data/raw/       downloaded data, not in git
```
