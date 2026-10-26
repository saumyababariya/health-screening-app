# Screening → model input mapping

Used by `POST /api/screenings/{screening_id}/predict`. Code: `backend/app/services/screening_adapter.py`.
Status: Task 7. The models are screening and decision-support tools, not diagnostic tools.

## 1. Field mapping

Source names are the columns of `models.Screening` (Saumya's schema). Text values are matched
case-insensitively after trimming.

| Source field (screening) | Model input (ClinicalIntake) | Transformation | Fallback if missing |
|---|---|---|---|
| `age` (int) | `age` | as is; under 18 → not eligible (see §3) | **missing field** (422) |
| `gender` | `gender`, `sex` | `female`→Female, `male`→Male, any other non-empty text→Other. `sex` = 1 for Male, else 0 | **missing field** |
| `smoking_history` | `smoking_history`, `currentSmoker` | `never`/`former`/`current` as is; `no_info` / `no info` → "No Info". `currentSmoker` = 1 only for `current` | null/blank → "No Info" plus an assumption entry. Any other text → `invalid_values` |
| `systolic_bp` (mmHg) | `sysBP` | as is | **missing field** |
| `diastolic_bp` (mmHg) | `diaBP` | as is | **missing field** |
| `blood_glucose` (mg/dL) | `blood_glucose_level` and `glucose` | as is (Random Blood Glucose / RBS; same value feeds both models) | **missing field** |
| `bmi` (kg/m²) | `bmi`, `BMI` | as is | computed from `height` (cm) and `weight` (kg): `round(kg / (cm/100)², 1)`, reported as `bmi_computed`. If that is not possible → **missing field** `bmi` |
| `on_bp_medication` (yes/no) | `BPMeds` | yes→1, no→0 | null → 0 plus an assumption entry |
| `prev_cvd` (yes/no) | `heart_disease` | yes→1, no→0 | null → 0 plus an assumption entry |
| `heart_rate` (bpm) *not on the form yet* | `heartRate` | as is | **75.0 bpm** (median of CVD training data), reported in `estimatedFields` |
| `cigarettes_per_day` *not on the form yet* | `cigsPerDay` | current smoker: as is. Not a current smoker: always 0 (a value given anyway is ignored with a warning) | current smoker with no value: **20.0** (median among current smokers in the CVD training data), reported in `estimatedFields` |

Not set by the adapter on purpose, the predictor derives them:

* **hypertension / prevalentHyp**: rule on the measured BP (`sysBP ≥ 140` or `diaBP ≥ 90`). The screening's
  `prev_hypertension` is **not** used.
* **diabetes input of the CVD model**: 1 if the calibrated diabetes probability ≥ 0.21. The screening's
  `prev_diabetes` is **not** used.

Screening fields that have no model input and are not used: `alcohol_use`, `physical_activity`,
`waist_circumference`, `family_history_*`, `prev_diabetes`, `prev_hypertension`, `symptoms`, `notes`.
`ClinicalIntake` fields without a screening counterpart are only `heartRate` and `cigsPerDay`.

If several required fields are missing, they are all returned together
(`422 {"detail": {"code": "missing_fields", "fields": [...]}}`).

## 2. Fallback constants and provenance

Computed once from the TRAINING splits (`ml/data/splits/*_split.pkl`, `X_train`; test data not used):

| Constant | Value | Source |
|---|---|---|
| Heart rate fallback | 75.0 bpm | median `heartRate`, CVD `X_train`, 3,392 rows |
| Cigarettes/day fallback (current smokers) | 20.0 | median `cigsPerDay` where `currentSmoker == 1`, CVD `X_train`, 1,669 rows |
| Diabetes model training age range | 18–80 | `age` min/max, diabetes `X_train`, 66,207 rows |
| CVD model training age range | 32–70 | `age` min/max, CVD `X_train` |

The v2 `*_meta.json` files do not store feature ranges, so these are constants in the adapter. Re-compute them if the
models are retrained.

An estimated value is a placeholder, not a measurement. The response lists every estimate in
`meta.estimatedFields` (`{field, value, reason}`) and the UI should show that the result used an estimate.

## 3. Age rules

* Age under 18 → `422 {"code": "not_eligible_age"}`; nothing is saved. Age 18 is accepted.
* Age outside the training range of **either** model → the prediction still runs and `meta.warnings` gets
  `age_outside_training_range: <model> model was trained on ages X-Y, got N` (one entry per model).
  In practice any age under 32 or over 70 gets the CVD warning, and over 80 gets both.
* Age missing → missing field.

## 4. What is saved (`predictions` table)

Three rows per screening, replaced as a unit on every call. One row per `disease` (`hypertension`, `diabetes`,
`cardiovascular`); `risk_level` is `Low`/`Medium`/`High`; `probability` is on the card's 0–100 scale (1 decimal),
**null for hypertension**; `contributing_factors` is the card's factors joined with `", "`; `model_version` is the
model version (`2.0.0`), or `rule` for hypertension.

## 4b. Reported history

A patient can report a prior diagnosis and still get a "Low" card. The adapter therefore reports what the patient said;
**predictions, bands and probabilities are not affected** (the same clinical values give identical cards with or without the
flags). `prev_diabetes` and `prev_hypertension` are display-only; `prev_cvd` and `on_bp_medication` also feed the model as
before (`heart_disease`, `BPMeds`). A null value means "not reported".

| Screening field = yes | `meta.warnings` code | `meta.reportedHistory` key |
|---|---|---|
| `prev_diabetes` | `reported_prior_diabetes` | `diabetes` |
| `prev_hypertension` | `reported_prior_hypertension` | `hypertension` |
| `prev_cvd` | `reported_prior_cvd` | `cvd` |
| `on_bp_medication` | `on_bp_medication` | `onBpMedication` |

Request for the frontend owner: show a banner when any `reported_prior_*` warning is present, for example "Patient reports a
prior diagnosis. This screening result is not a diagnosis. Refer for clinical management."

## 5. Requests for the frontend/backend owner

1. Add **`heart_rate`** (bpm, number) and **`cigarettes_per_day`** (number, shown only when smoking is "current") to the
   form, the `ScreeningBase` schema, the `Screening` model and the database. Use exactly these attribute names: the
   adapter already reads them and stops using the fallbacks as soon as values arrive.
2. **Resolved (Clinical Confirmation)**: The clinical advisor and project owner confirmed that `blood_glucose`
   is operationally defined as **Random Blood Glucose (RBS)** (capillary blood tested via glucometer regardless of when
   the patient last ate). The intake form field label is `Random Blood Glucose (RBS) (mg/dL)` with the helper note:
   `Capillary glucometer reading taken at any time, regardless of when the patient last ate. Do not enter a fasting-only, 2-hour post-meal or glucose-tolerance test result.`
   Both the intake form and result page display the clinical disclaimer:
   `This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.`
3. Render a **null probability as "rule-based"**, not "null%". Cards now carry `method` (`"rule"` or `"model"`) and
   `probabilityLabel` (`"<1%"`, `">99%"`, `"23%"`, or null): show `probabilityLabel` instead of formatting
   `probability` yourself, because the calibrated models can output exactly 0% and 100%.
4. The result page can use the response as is: it is a keyed object (`hypertension` / `diabetes` / `cvd`), the same
   shape the page's mock data uses, plus `meta`.
5. Handle `422` bodies: `detail.code` is `missing_fields` (with `detail.fields`), `not_eligible_age` or
   `invalid_values`.
