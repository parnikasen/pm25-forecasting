# Forecasting PM2.5 in Kolkata and 16 Indian cities

Can tomorrow's PM2.5 level in Kolkata be forecast more accurately than "tomorrow will be like today"? Yes, by 11%, but only once the model learns from 17 cities instead of one. This project combines CPCB pollution measurements with weather reanalysis data, evaluates every forecast chronologically, explains what drives the predictions, measures what the 2020 lockdown did to the air, and runs a live next-day forecast shown in an interactive web app.

## Status

| Part | Notebook | Status |
|---|---|---|
| 1 | [Exploration and baselines](notebooks/01_exploration_and_baselines.ipynb) | done |
| 2 | [Forecasting models](notebooks/02_forecasting_models.ipynb): ridge regression, LightGBM, SHAP | done |
| 2b | [Learning from many cities](notebooks/02b_many_cities.ipynb): one log-scale model trained on 17 cities | done |
| 3 | [The 2020 lockdown as a natural experiment](notebooks/03_lockdown_natural_experiment.ipynb): weather-based counterfactual, placebo test, forecasting under shift | done |
| 4 | [Interactive web app](web/): React + D3 replay of daily forecasts for 17 cities, accuracy, lockdown counterfactuals (a simpler [Streamlit version](app/dashboard.py) is kept too) | done |
| 5 | [Live forecast](src/aqi/live.py): next-day forecasts for all 17 cities from a model retrained daily on 2022–2026 data ([comparison](src/aqi/retrain.py)), shown at the top of the web app | done |

## Findings

- PM2.5 follows a strong seasonal cycle: monthly means range from 22 µg/m³ (August) to 148 µg/m³ (January).
- It is highly persistent from day to day (lag-1 autocorrelation 0.93).
- Rain and a shallow night-time boundary layer go with high pollution (Spearman ρ ≈ −0.70).
- **Baseline to beat** (1 Jul 2019 – 24 Mar 2020): persistence, MAE 12.97 µg/m³, 65% of days in the correct CPCB category.
- **Part 2:** with only one training winter, no model beats persistence. Ridge regression ties with it (MAE 13.13), and LightGBM is significantly worse (MAE 15.79, bootstrap 95% CI excludes zero). The models do cut error by about a quarter on days with large swings, but over-predict movement on calm days.
- **Part 2b:** one LightGBM model trained on 17 Indian cities on the log scale **beats persistence by 11%** on Kolkata (MAE 11.55 µg/m³, bootstrap 95% CI −2.04 to −0.87, bias −0.28). With the forecast day's weather as a stand-in for a weather forecast, the gain reaches 15%. More winters mattered more than picking cities with a similar climate.
- **Part 3:** against a weather-based counterfactual, the lockdown cut Kolkata's NO₂ by 67% and PM2.5 by 44%. A placebo test on 2019 shows that PM2.5 was already falling year on year (median −20% across cities), so the conservative cross-city estimate is −21% for PM2.5 and −37% for NO₂. NO₂ fell immediately; PM2.5 lagged. The pooled forecaster stayed slightly ahead of persistence during the shift (MAE 3.94 against 4.09).
- **Across all 17 cities**, the same pooled model has a lower MAE than persistence in every city over the winter test period, and in 16 of 17 during the lockdown (single walk-forward run, without per-city significance tests).

- **Live forecast:** retrained on 2022–2026 data, the model beat persistence on 60 held-out days across the 17 cities (MAE 14.38 against 15.64). These scores are measured against CAMS model estimates, not station readings, so they are provisional: CAMS reads roughly half the station level in Delhi's winters and misses spikes such as Diwali fireworks (97 µg/m³ on Diwali 2026, where past Diwalis show 300–420 at the stations). Replacing CAMS with station readings is the next step.

## Data

- **Pollution, 2015–2020:** *Air Quality Data in India (2015–2020)* on Kaggle (`rohanrao/air-quality-data-in-india`), compiled from CPCB station readings. Kolkata: 10 Apr 2018 – 1 Jul 2020, 7 WBPCB stations.
- **Pollution, 2022 onwards:** [Open-Meteo air quality API](https://open-meteo.com/en/docs/air-quality-api), which serves CAMS global model estimates (about 40 km grid). Used only for the live forecast.
- **Weather:** [Open-Meteo](https://open-meteo.com/) historical weather (ERA5 reanalysis) and forecast APIs, one point per city (Kolkata: 22.57° N, 88.36° E).

All are downloaded automatically into `data/raw/` (not committed) the first time they are needed.

## Setup

```text
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m jupyter lab
.venv\Scripts\python -m streamlit run app\dashboard.py
```

### Web app

The web app is a static React + TypeScript site that reads precomputed JSON from `web/public/data/` (committed, about 170 kB), so it needs no server.

```text
cd web
npm install
npm run dev
```

`npm run build` writes a deployable static site to `web/dist/`. To regenerate the data after changing a model, run `.venv\Scripts\python -m aqi.export_web` with `PYTHONPATH=src`.

Features: an interactive smog field in the hero whose density follows the selected day's PM2.5 (move the cursor to clear the air, click for a gust), an animated gauge, a scrolling ticker of every city's forecast, keyboard shortcuts (Space to play, arrow keys to step), a sticky city and date control with a day-by-day replay, the forecast against observation and persistence with CPCB category bands, a heatmap of the last three months of air in all 17 cities, a per-city accuracy comparison, the lockdown counterfactual and placebo test, and light and dark themes. Every chart has hover details and a table view. Category colours use a single-hue ramp validated for colour-vision deficiency and are always paired with the category name.

### Live forecast

```text
set PYTHONPATH=src
.venv\Scripts\python -m aqi.live
```

Each run retrains the model on every day from September 2022 to yesterday for the 17 cities (CAMS air quality and ERA5 weather from [Open-Meteo](https://open-meteo.com/), free, no key, cached in `data/raw/` and topped up incrementally) and writes `web/public/data/live.json`. For each city it records what the model would have predicted for each of the last 14 days, using a model trained only on data from before that window and inputs from the evening before; what was then measured; today's prediction and reading so far; and tomorrow's forecast. It also scores those two weeks against the "same as today" guess and counts how often the forecast landed in the right air-quality category.

`python -m aqi.retrain` checks whether retraining on recent data helps. It hides the last 60 days, trains each candidate on everything before them, and forecasts the hidden days for all 17 cities (1,020 forecasts):

| Model | Mean absolute error (µg/m³) | Right category | Kolkata error |
|---|---|---|---|
| Persistence ("same as today") | 15.64 | 62.4% | 21.14 |
| 2015–2020 station data only | 14.90 | 64.3% | 20.96 |
| Station + 2022–2026 data | 14.40 | 65.3% | 19.92 |
| 2022–2026 data only (used live) | 14.38 | 65.8% | 18.50 |

A 120-day hold-out gives the same ordering. The gain over the station-only model is modest (about 3.5%) but consistent; on the noisier 14-day window shown on the site, the retrained model happened to do slightly worse (18.0 vs 17.5).

The web app opens with this: today's prediction against today's reading, tomorrow's forecast with plain health advice, a two-week predicted-against-actual chart, tomorrow across all 17 cities, and an explanation of the categories. The technical sections from the 2019–20 tests follow under "Behind the scenes".

Caveat: the live model learns from and is scored against CAMS estimates, which combine satellite and ground data with an atmospheric model and tend to read lower than Indian ground stations in winter. The numbers are indicative, not official readings. The two-week score is measured against those same CAMS estimates, so it shows how well the model tracks CAMS, not official stations.

The dashboard's first start downloads the data and precomputes forecasts for every city (several minutes, mostly waiting on the weather API's rate limit). Later starts read the cached results from `data/processed/`.

## Layout

```text
notebooks/      analysis notebooks, saved with outputs
web/            React + D3 web app (static)
app/            Streamlit dashboard
src/aqi/        data loading, features, walk-forward evaluation, counterfactuals, live forecast
data/raw/       downloaded data, not in git
data/processed/ precomputed dashboard data, not in git
```
