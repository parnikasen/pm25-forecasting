# Forecasting PM2.5 in Kolkata and 16 Indian cities

**Live site:** https://parnikasen.github.io/pm25-forecasting/

Can tomorrow's PM2.5 level in Kolkata be forecast more accurately than "tomorrow will be like today"? Yes, by 11%, but only once the model learns from 17 cities instead of one. This project combines CPCB pollution measurements with weather reanalysis data, evaluates every forecast chronologically, explains what drives the predictions, measures what the 2020 lockdown did to the air, and runs a live next-day forecast shown in an interactive web app.

## Status

| Part | Notebook | Status |
|---|---|---|
| 1 | [Exploration and baselines](notebooks/01_exploration_and_baselines.ipynb) | done |
| 2 | [Forecasting models](notebooks/02_forecasting_models.ipynb): ridge regression, LightGBM, SHAP | done |
| 2b | [Learning from many cities](notebooks/02b_many_cities.ipynb): one log-scale model trained on 17 cities | done |
| 3 | [The 2020 lockdown as a natural experiment](notebooks/03_lockdown_natural_experiment.ipynb): weather-based counterfactual, placebo test, forecasting under shift | done |
| 4 | [Interactive web app](web/): React + D3 replay of daily forecasts for 17 cities, accuracy, lockdown counterfactuals (a simpler [Streamlit version](app/dashboard.py) is kept too) | done |
| 5 | [Live forecast](src/aqi/live.py): next-day forecasts for all 17 cities from a model retrained on station readings from 2015 to now ([model improvements and fair test](src/aqi/improve.py)), shown at the top of the web app | done |

## Findings

- PM2.5 follows a strong seasonal cycle: monthly means range from 22 µg/m³ (August) to 148 µg/m³ (January).
- It is highly persistent from day to day (lag-1 autocorrelation 0.93).
- Dry days and a shallow night-time boundary layer go with high pollution: PM2.5 tends to be lower when there is more rain or a higher boundary layer (Spearman ρ ≈ −0.70 for each).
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

### Deployment

[`deploy.yml`](.github/workflows/deploy.yml) reruns the live forecast twice a day (about 06:17 and 19:47 IST), and on every push to `main`, then builds the site and publishes it to GitHub Pages. It needs the OpenAQ key as a repository secret named `OPENAQ_API_KEY`. If an update fails, the last published version stays up.

### Live forecast

```text
set PYTHONPATH=src
.venv\Scripts\python -m aqi.live
.venv\Scripts\python -m aqi.improve
```

`aqi.live` needs a free [OpenAQ](https://openaq.org/) API key in a `.env` file at the project root (`OPENAQ_API_KEY=...`, gitignored) or in the `OPENAQ_API_KEY` environment variable. Each run:

1. Tops up daily PM2.5 from up to 15 official monitors per city (CPCB, state boards and US Embassy monitors) through OpenAQ, from July 2020 on. Low-cost sensors are left out, outlier stations on a given day are dropped, and the city value is the mean of the rest. Together with the Kaggle CPCB data this gives station readings from 2015 to now.
2. Retrains the model on all reliable station days (at least half the day's hours reported), using recent PM2.5, today's and tomorrow's weather (ERA5 for past days, a weather forecast for tomorrow), the calendar, and CAMS atmospheric model estimates as an extra input.
3. Writes `web/public/data/live.json`: for each city, the last two weeks of predictions (from a model trained before that window) against measured values, the latest measured day, today's and tomorrow's forecasts, and the last three months of measurements for the heatmap.

Station readings reach OpenAQ a day or two late, and recent days are often incomplete. To forecast from today rather than from two days ago, `aqi.cpcb_now` reads the Central Pollution Control Board's real-time feed on [data.gov.in](https://data.gov.in/resource/real-time-air-quality-index-various-locations) (public sample key). That feed reports PM2.5 as the AQI sub-index of the 24-hour average, so it is converted back to µg/m³ with CPCB's breakpoints (0–30–60–90–120–250 µg/m³ for 0–50–100–200–300–400). On 26 Dec 2026 the converted city values correlated 0.93 with OpenAQ's daily values for the day before. Each snapshot is saved to `data/raw/cpcb_snapshots.csv` so the feed can be checked against OpenAQ's calendar-day values as they arrive. Today's feed value is used as the latest reading, shown as "so far today", and never scored. Days with less than half their hours are marked partial: they can feed the forecast as the latest reading but are left out of all scores. Coverage has gaps: for 13 of the 17 cities OpenAQ has no data for 2023–2024, and five small cities have only one or two monitors.

#### Improving the model

`aqi.improve` chooses changes on a separate validation winter (Oct 2025 – Mar 2026, 2,824 city-days) and keeps the last 60 days untouched for the final test.

Inputs, validation MAE (µg/m³):

| Model | MAE |
|---|---|
| Persistence | 12.33 |
| Previous live model | 10.83 |
| + city identity | 10.84 |
| + city + Diwali window | 10.67 |
| + city + Diwali + target-day wind direction | 10.65 |
| same, tuned (15 leaves, 800 trees, learning rate 0.03, min 60 per leaf) | **10.46** |

Station readings arrive one to three days late, so "tomorrow" is often two or three days after the last reading. Separate models per lead time beat one shared model (validation, 1 day ahead: 10.46 against 11.07).

**Final test**, 27 Oct – 25 Dec 2026, against the monitors (about 958 city-days per row):

| Days ahead | Persistence | Previous model, given stale data | New model | New, right category |
|---|---|---|---|---|
| 1 | 12.79 | 11.60 | 11.66 | 71.6% |
| 2 | 18.65 | 16.17 | **14.53** | 62.5% |
| 3 | 21.38 | 19.14 | **15.28** | 58.6% |

At one day ahead the two models are tied (Kolkata improves from 10.04 to 9.83). The gain is in the two- and three-day cases the live forecast actually faces, where the error drops by 10–20%. The test uses the weather that actually followed in place of a forecast, so live accuracy may be slightly lower.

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
