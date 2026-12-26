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
| 5 | [Live forecast](src/aqi/live.py): next-day forecasts for all 17 cities from a model retrained on station readings from 2015 to now ([fair test](src/aqi/retrain.py)), shown at the top of the web app | done |

## Findings

- PM2.5 follows a strong seasonal cycle: monthly means range from 22 µg/m³ (August) to 148 µg/m³ (January).
- It is highly persistent from day to day (lag-1 autocorrelation 0.93).
- Rain and a shallow night-time boundary layer go with high pollution (Spearman ρ ≈ −0.70).
- **Baseline to beat** (1 Jul 2019 – 24 Mar 2020): persistence, MAE 12.97 µg/m³, 65% of days in the correct CPCB category.
- **Part 2:** with only one training winter, no model beats persistence. Ridge regression ties with it (MAE 13.13), and LightGBM is significantly worse (MAE 15.79, bootstrap 95% CI excludes zero). The models do cut error by about a quarter on days with large swings, but over-predict movement on calm days.
- **Part 2b:** one LightGBM model trained on 17 Indian cities on the log scale **beats persistence by 11%** on Kolkata (MAE 11.55 µg/m³, bootstrap 95% CI −2.04 to −0.87, bias −0.28). With the forecast day's weather as a stand-in for a weather forecast, the gain reaches 15%. More winters mattered more than picking cities with a similar climate.
- **Part 3:** against a weather-based counterfactual, the lockdown cut Kolkata's NO₂ by 67% and PM2.5 by 44%. A placebo test on 2019 shows that PM2.5 was already falling year on year (median −20% across cities), so the conservative cross-city estimate is −21% for PM2.5 and −37% for NO₂. NO₂ fell immediately; PM2.5 lagged. The pooled forecaster stayed slightly ahead of persistence during the shift (MAE 3.94 against 4.09).
- **Across all 17 cities**, the same pooled model has a lower MAE than persistence in every city over the winter test period, and in 16 of 17 during the lockdown (single walk-forward run, without per-city significance tests).

- **Live forecast:** trained on station readings from 2015 to now, the model beats persistence on 60 held-out days across the 17 cities, graded against the monitors (MAE 11.60 against 12.79, right category 74% against 70%; in Kolkata 9.88 against 12.88). An earlier version trained on CAMS model estimates was twice as far off; see below.

## Data

- **Pollution, 2015–2020:** *Air Quality Data in India (2015–2020)* on Kaggle (`rohanrao/air-quality-data-in-india`), compiled from CPCB station readings. Kolkata: 10 Apr 2018 – 1 Jul 2020, 7 WBPCB stations.
- **Pollution, July 2020 onwards:** [OpenAQ](https://openaq.org/) daily averages from official CPCB, state-board and US Embassy monitors (free API key needed).
- **CAMS estimates, 2022 onwards:** [Open-Meteo air quality API](https://open-meteo.com/en/docs/air-quality-api), global atmospheric model estimates on a ~40 km grid. Used only as an extra model input, never as the measured value.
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
.venv\Scripts\python -m aqi.retrain
```

`aqi.live` needs a free [OpenAQ](https://openaq.org/) API key in a `.env` file at the project root (`OPENAQ_API_KEY=...`, gitignored). Each run:

1. Tops up daily PM2.5 from up to 15 official monitors per city (CPCB, state boards and US Embassy monitors) through OpenAQ, from July 2020 on. Low-cost sensors are left out, outlier stations on a given day are dropped, and the city value is the mean of the rest. Together with the Kaggle CPCB data this gives station readings from 2015 to now.
2. Retrains the model on all reliable station days (at least half the day's hours reported), using recent PM2.5, today's and tomorrow's weather (ERA5 for past days, a weather forecast for tomorrow), the calendar, and CAMS atmospheric model estimates as an extra input.
3. Writes `web/public/data/live.json`: for each city, the last two weeks of predictions (from a model trained before that window) against measured values, the latest measured day, today's and tomorrow's forecasts, and the last three months of measurements for the heatmap.

Station readings reach OpenAQ a day or two late, and recent days are often incomplete. Days with less than half their hours are marked partial: they can feed the forecast as the latest reading but are left out of all scores. Coverage has gaps: for 13 of the 17 cities OpenAQ has no data for 2023–2024, and five small cities have only one or two monitors.

`aqi.retrain` is the fair test. It hides the last 60 days, trains each candidate on everything before them, and forecasts the hidden days for all 17 cities against what the monitors measured (959 city-days, 27 Oct – 23 Dec 2026):

| Model | MAE (µg/m³) | Right category | Kolkata MAE |
|---|---|---|---|
| Persistence ("same as today") | 12.79 | 69.8% | 12.88 |
| Trained on CAMS estimates (earlier live version) | 25.37 | 46.7% | 34.44 |
| Stations | 11.90 | 71.7% | 11.43 |
| Stations + CAMS | 11.83 | 71.3% | 11.41 |
| Stations + tomorrow's weather | 11.75 | 73.8% | 9.87 |
| **Stations + CAMS + tomorrow's weather (used live)** | **11.60** | **73.6%** | **9.88** |

The test uses the weather that actually followed as a stand-in for a weather forecast, so live accuracy may be slightly lower. A 120-day hold-out gives the same ordering.

**What went wrong first.** An earlier live version used CAMS atmospheric model estimates as both training data and "actual" values, because the station dataset ended in 2020. CAMS reads about half the station level in Delhi's winters and misses firecracker spikes entirely: on Diwali 2026 (8 November) CAMS gave Delhi 97 µg/m³, while 15 stations averaged 271. Graded against real monitors, that version was twice as far off as persistence. It was replaced with the station-trained model above.

The dashboard's first start downloads the data and precomputes forecasts for every city (several minutes, mostly waiting on the weather API's rate limit). Later starts read the cached results from `data/processed/`.

## Layout

```text
notebooks/      analysis notebooks, saved with outputs
web/            React + D3 web app (static)
app/            Streamlit dashboard
src/aqi/        data loading, features, walk-forward evaluation, counterfactuals, station data, live forecast
data/raw/       downloaded data, not in git
data/processed/ precomputed dashboard data, not in git
```
