# Tuning, calibration and thresholds: summary

Everything below uses the training data only (cross-validation and out-of-fold predictions). No test-set results are reported here.

## Diabetes

Model: XGBoost with class weights. Training rows: 66207, disease rate 10.2%.

### 1. Tuning

We searched settings with RandomizedSearchCV and scored them by PR-AUC (how well the model ranks sick people above healthy ones, which is more informative than accuracy when the disease is rare).

| | PR-AUC (CV) |
|---|---|
| Before (Task 2 default) | 0.710 +/- 0.007 |
| Best found by the search | 0.711 |

Gain: +0.000. That is NOT bigger than the fold-to-fold variation, so tuning did not clearly help and we kept the simpler Task 2 default setting.
Settings used: `{'n_estimators': 300, 'max_depth': 4, 'learning_rate': 0.05, 'subsample': 0.8, 'colsample_bytree': 0.8}`.

Search size: 30 random settings (planned 30).

### 2. Calibration

A model's raw score is not always a true probability (the class weights push scores upwards). We fixed this with a separate calibrator (IsotonicRegression(out_of_bounds='clip')) fitted on out-of-fold predictions. Lower is better for both numbers (Brier = squared error of the probabilities, ECE = average gap between predicted and observed rate).

| | Brier | ECE |
|---|---|---|
| Raw | 0.1124 | 0.1727 |
| Calibrated (cross-fitted, honest) | 0.0492 | 0.0007 |
| Calibrated (in-sample, used for thresholds) | 0.0489 | 0.0002 |

### 3. Risk bands

Two cut-points on the calibrated probability: **Low** below 0.13, **Medium** from 0.13 to 0.21, **High** from 0.21 up.

- `t_screen` = 0.13: the highest cut-off that still catches at least 80.0% of true cases (measured: recall 81.2%, precision 37.5%). In a field setting this flags **22.0%** of screened adults (Medium + High) to catch about 81.2% of cases.
- `t_high` = 0.21: about 53.2% of people at or above it truly have the condition (precision target 50.0%; recall at this cut-off 65.9%); these are 12.6% of people, to prioritise for follow-up.

| Band | Share of people | Observed disease rate |
|---|---|---|
| Low | 78.0% | 2.5% |
| Medium | 9.4% | 16.5% |
| High | 12.6% | 53.2% |

Both targets were reachable; no fallback was needed.

## CVD (10-year heart disease)

Model: Logistic Regression with balanced class weights. Training rows: 3392, disease rate 15.2%.

### 1. Tuning

We searched settings with GridSearchCV and scored them by PR-AUC (how well the model ranks sick people above healthy ones, which is more informative than accuracy when the disease is rare).

| | PR-AUC (CV) |
|---|---|
| Before (Task 2 default) | 0.352 +/- 0.048 |
| Best found by the search | 0.353 |

Gain: +0.001. That is NOT bigger than the fold-to-fold variation, so tuning did not clearly help and we kept the simpler Task 2 default setting.
Settings used: `{'C': 1.0}`.

Logistic Regression max_iter = 5000 (no convergence warning: True).

### 2. Calibration

A model's raw score is not always a true probability (the class weights push scores upwards). We fixed this with a separate calibrator (Platt scaling (LogisticRegression on logit(raw))) fitted on out-of-fold predictions. Lower is better for both numbers (Brier = squared error of the probabilities, ECE = average gap between predicted and observed rate).

| | Brier | ECE |
|---|---|---|
| Raw | 0.2084 | 0.2878 |
| Calibrated (cross-fitted, honest) | 0.1166 | 0.0150 |
| Calibrated (in-sample, used for thresholds) | 0.1161 | 0.0139 |

### 3. Risk bands

Two cut-points on the calibrated probability: **Low** below 0.14, **Medium** from 0.14 to 0.28, **High** from 0.28 up.

- `t_screen` = 0.14: the highest cut-off that still catches at least 70.0% of true cases (measured: recall 71.5%, precision 25.9%). In a field setting this flags **41.9%** of screened adults (Medium + High) to catch about 71.5% of cases.
- `t_high` = 0.28: about 35.3% of people at or above it truly have the condition (precision target 35.0%; recall at this cut-off 29.5%); these are 12.7% of people, to prioritise for follow-up.

| Band | Share of people | Observed disease rate |
|---|---|---|
| Low | 58.1% | 7.5% |
| Medium | 29.2% | 21.8% |
| High | 12.7% | 35.3% |

Both targets were reachable; no fallback was needed.

## Caveats

- Thresholds and calibration come from out-of-fold training predictions, so they are estimates; the real check on unseen data comes later.
- This is a screening aid, not a diagnosis. A Low band does not mean zero risk (see the observed rate in the Low band).
- The CVD data had missing values filled with training medians before this work started (see docs/ml_data_lineage.md).
