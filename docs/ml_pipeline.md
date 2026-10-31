# ASHA Health Screening ML Pipeline

## Overview
A three-stage chain that turns a screening into three risk cards: **hypertension** (clinical rule), **diabetes**
(XGBoost) and **cardiovascular / CVD** (logistic regression). The final models are the portable, pickle-free **v2
artifacts** in `backend/app/ml/artifacts/v2/`. Code: `backend/app/ml/predictor.py` (chain),
`portable_models.py` (models), `rules.py` (hypertension). The same models run offline in the browser
(see [edge_scoring.md](edge_scoring.md)).

## Important Medical Safety Notice
This is a screening and decision-support system. Predicted risks are not a diagnosis, confirmed disease, or medical
certainty. The models are not validated on Indian field data and were trained and calibrated for adults (age >= 18) only.

## Patient Identity (Aadhaar) Separation
Aadhaar and other identity fields are never passed into the models, SHAP explanations or any ML artifact.

## Three-Stage Prediction Flow

### Stage 1: Hypertension rule
`sysBP >= 140 OR diaBP >= 90` -> hypertension = 1, otherwise 0. Any supplied hypertension value is overridden.
The result is deterministic, so the hypertension card has `probability: null` and `method: "rule"` (no SHAP).
The flag is also an input of stages 2 and 3 (`hypertension` / `prevalentHyp`).

### Stage 2: Diabetes model (XGBoost)
- Inputs: `gender`, `age`, `hypertension`, `heart_disease`, `smoking_history`, `bmi`, `blood_glucose_level`,
  encoded to 14 columns (the order is stored in `diabetes_meta.json`).
- Standard scaling, XGBoost (`diabetes_xgb.json`), then an isotonic calibrator (stored as threshold arrays).
- Frozen thresholds on the calibrated probability: **t_screen 0.13, t_high 0.21**.
  Band: Low < 0.13 <= Medium < 0.21 <= High.

### Stage 3: CVD model (logistic regression)
- 12 inputs: `age`, `sex`, `currentSmoker`, `cigsPerDay`, `BPMeds`, `prevalentHyp` (stage 1), `diabetes`,
  `sysBP`, `diaBP`, `BMI`, `heartRate`, `glucose`.
- `diabetes` is 1 when the calibrated diabetes probability is >= **0.21** (`cvd_input_diabetes_threshold`).
- Standard scaling, logistic regression, then a Platt calibrator.
- Frozen thresholds: **t_screen 0.14, t_high 0.28**.

Thresholds, scalers, coefficients and calibrators live in `diabetes_meta.json` / `cvd_meta.json`
(model version 2.0.0). Training scripts are in `ml/scripts/`; `ml/scripts/package_artifacts_v2.py` writes the artifacts.

## Held-out test results (frozen models, `ml/scripts/results/test_evaluation_*.json`)
| | Diabetes | CVD |
|---|---|---|
| Test rows (positives) | 16,552 (1,683) | 848 (129) |
| ROC-AUC | 0.928 | 0.702 |
| PR-AUC | 0.719 | 0.302 |
| Recall / precision at t_screen | 0.835 / 0.385 | 0.651 / 0.251 |

The CVD model is weak (ROC-AUC 0.70) and is for screening support only.

## SHAP explanations
- Diabetes: `shap.TreeExplainer` on the XGBoost model (scaled space, log-odds).
- CVD: exact linear SHAP, `coef * scaled value` (log-odds).
- Hypertension: no SHAP, the rule is shown instead.
- Explanations show what pushed a score up or down; they do not establish causes.
Served by `GET /api/screenings/{id}/explanation` (supervisor only), see [explanation_endpoint.md](explanation_endpoint.md).

## Artifact locations
`backend/app/ml/artifacts/v2/`: `diabetes_meta.json`, `diabetes_xgb.json`, `cvd_meta.json`, `golden_vectors.json`
(reference inputs and outputs used by `backend/tests/test_portable_models.py`). No scikit-learn or pickle is needed
at inference time. The older v1 pickles are no longer used by the backend and are no longer tracked in git.
