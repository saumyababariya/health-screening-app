# Explanation endpoint (Task 9)

`GET /api/screenings/{screening_id}/explanation?limit=10`

Numeric per-feature SHAP contributions for the doctor dashboard charts. **Read-only**: the explanation is
recomputed on demand from the stored screening (adapter -> predictor), nothing is written and the schema is
unchanged. Screening support only, not a diagnosis.

## Request

| | |
|---|---|
| Auth / access | Same as `POST /api/screenings/{id}/predict`: any authenticated, active user. 401 no/bad token, 403 inactive user, 404 unknown screening. |
| `limit` | Contributions returned per model, 1-30, default 10. Outside that range -> 422. |
| 422 bodies | Identical to predict: `detail.code` is `missing_fields` (with `fields`), `not_eligible_age` (with `message`) or `invalid_values` (with `fields`, `messages`). |

## Response

```json
{
  "screeningId": "...",
  "diseases": {
    "hypertension": { "method": "rule", "riskLevel": "High", "probability": null,
                      "rule": { "sysBP": 168.0, "diaBP": 102.0, "sysThreshold": 140, "diaThreshold": 90,
                                "sysExceeds": true, "diaExceeds": true },
                      "contributions": [] },
    "diabetes": { "riskLevel", "probability", "probabilityLabel", "scoreSpace": "log-odds",
                  "baseValue", "rawScore", "contributions": [ ... ], "remainder": { "count", "shap" } },
    "cvd":      { same structure as diabetes }
  },
  "consistentWithStored": true,
  "meta": { "estimatedFields", "assumptions", "warnings", "reportedHistory", "modelVersion", "explanationVersion": "1" }
}
```

Each contribution:

| field | meaning |
|---|---|
| `feature` | Model input key (`age`, `sysBP`, `glucose`, `blood_glucose_level`, `gender`, `smoking_history`, ...). One-hot columns are summed into their input (`gender_*` -> `gender`, `smoking_history_*` -> `smoking_history`); the sum is still additive. |
| `label` | Bare feature name for the chart axis, no value inside. |
| `displayValue` | The patient's value as text: `"168 mmHg"`, `"yes"`, `"current"`, `"30"`. |
| `shap` | Contribution in log-odds (see below). Positive pushes the score up. |
| `direction` | `"increases"` if `shap > 0`, else `"decreases"`. |
| `share` | `abs(shap)` divided by the sum of `abs(shap)` over **all** the model's features (not just the returned ones), 0-1. The shares of all features sum to 1; the returned ones sum to less when there is a remainder. It is a relative size, not a probability. |
| `estimated` | `true` when the model input was not measured but filled in by the adapter (listed in `meta.estimatedFields`): `heartRate`, `cigsPerDay` (current smoker, none recorded), `bmi`/`BMI` (computed from height and weight). |
| `rank` | 1 = largest `abs(shap)`. Contributions are sorted by `abs(shap)` descending. |

`remainder` sums the features cut off by `limit` (`count` features, total `shap`). Diabetes has 7 features and CVD 12
after aggregation, so `limit >= 12` returns everything with `remainder = {count: 0, shap: 0}`.

`consistentWithStored`: `true` / `false` / `null`.
- `null`: no Prediction rows are stored for the screening (no prediction has been run).
- `false`: the stored rows are not exactly one each for hypertension, diabetes and cardiovascular (any partial or
  duplicated set, e.g. 1 or 2 rows, or 4 rows with a repeat), or any of the three differs from the recomputed result.
- `true`: exactly the three rows, and for each `riskLevel` is equal and `probability` is within 0.1 (both `null` for
  hypertension).

**If `false`, show a "re-run prediction" prompt**: the stored cards are incomplete or stale (the screening was edited,
or the model changed) and the chart would not match them. The explanation shown is always the fresh one.

## Units and additivity

`scoreSpace` is `"log-odds"`: SHAP is in the uncalibrated model-score space. For each model

```
baseValue + sum(contributions.shap) + remainder.shap  ==  rawScore
```

- **CVD**: `rawScore` = logit of the raw logistic-regression probability = intercept + coef x scaled value;
  `baseValue` = the intercept (zero background). This is exact (error ~1e-15).
- **Diabetes**: `rawScore` is XGBoost's **float32** margin. SHAP adds up the exact leaf values, the model adds them
  in float32, so `baseValue + sum(shap)` differs from `rawScore` by up to about 1e-5 (observed max 1.07e-5 over 7,000
  patients). That is far below chart resolution, but diabetes additivity is *not* exact, and the endpoint does not
  assert it at runtime. The tests allow 2e-5 for diabetes and 1e-5 for CVD.

The displayed `probability` is **calibrated** (a monotonic transform of `rawScore`: isotonic for diabetes, Platt for
CVD). Directions therefore agree with the percentage, but bar lengths are in log-odds, **not percentage points**.
A very large diabetes `shap` (e.g. -8 in scenario 6) shows a score far from the base, while the calibrated
probability just reads `<1%`.

The CVD model's `diabetes` input is the model-estimated screening result, not a diagnosis; its label says
"(model-estimated)", as on the cards.

## Labels: differences from the card wording

Cards (`factors`) are unchanged. In this endpoint `label` has no embedded value, and:

| feature | card factor | endpoint `label` / `displayValue` |
|---|---|---|
| `sysBP` / `diaBP` | `Systolic Blood Pressure (168.0 mmHg)` | `Systolic BP` / `168 mmHg` (`Diastolic BP`) |
| `blood_glucose_level`, `glucose` | `Blood Glucose Level (250.0 mg/dL)` | `Blood Glucose Level` / `250 mg/dL` |
| `bmi`, `BMI` | `Body Mass Index (31.0 kg/m²)` | `Body Mass Index` / `31 kg/m²` |
| `age` | `Age (70 Years)` | `Age` / `70 years` |
| `heartRate` | `Resting Heart Rate (82.0 bpm)` | `Resting Heart Rate` / `82 bpm` |
| `heart_disease` | `Self-Reported Heart Disease` / `No Heart Disease History` | `Heart disease (self-reported)` / `yes`, `no` |
| `BPMeds` | `On BP Medication` / `No BP Medication` | `On BP medication` / `yes`, `no` |
| `hypertension`, `prevalentHyp` | `Blood pressure at screening: high (>= 140/90)` | `Blood pressure at screening` / `high (>= 140/90)` or `normal` |
| `diabetes` (CVD input) | `Diabetes screening result: positive (model-estimated)` | `Diabetes screening result (model-estimated)` / `positive`, `negative` |
| `sex` / `gender` | `Gender (Male)` | `Sex` / `male` (CVD), `Gender` / `Male` (diabetes) |
| `currentSmoker` (CVD) | merged with cigs into `Tobacco Smoking (N cigs/day)` | `Current smoker` / `yes`, `no` |
| `cigsPerDay` (CVD) | `Tobacco Smoking (30.0 cigs/day)` | `Cigarettes per day` / `30` |
| `smoking_history` (diabetes) | `Tobacco Smoking (N cigs/day)` or `Smoking History (never)` | `Smoking history` / `never`, `former`, `current`, `no info`, ... (never "cigs/day") |

`currentSmoker` and `cigsPerDay` are two separate CVD model inputs, so they are two separate bars.

## Example (demo scenario 6: 58-year-old male, current smoker, 30 cigs/day, BP 168/102, glucose 118), `limit=3`

Values rounded to 4 decimals here; `meta` omitted.

```json
"diabetes": {
  "riskLevel": "Low", "probability": 0.0, "probabilityLabel": "<1%", "scoreSpace": "log-odds",
  "baseValue": 0.0145, "rawScore": -7.4153,
  "contributions": [
    { "feature": "blood_glucose_level", "label": "Blood Glucose Level", "displayValue": "118 mg/dL",
      "shap": -8.0933, "direction": "decreases", "share": 0.8696, "estimated": false, "rank": 1 },
    { "feature": "hypertension", "label": "Blood pressure at screening", "displayValue": "high (>= 140/90)",
      "shap": 0.5734, "direction": "increases", "share": 0.0616, "estimated": false, "rank": 2 },
    { "feature": "bmi", "label": "Body Mass Index", "displayValue": "27 kg/m²",
      "shap": -0.2419, "direction": "decreases", "share": 0.026, "estimated": false, "rank": 3 }
  ],
  "remainder": { "count": 4, "shap": 0.332 }
},
"cvd": {
  "riskLevel": "High", "probability": 49.4, "probabilityLabel": "49%", "scoreSpace": "log-odds",
  "baseValue": -0.2728, "rawScore": 1.8075,
  "contributions": [
    { "feature": "age", "label": "Age", "displayValue": "58 years",
      "shap": 0.621, "direction": "increases", "share": 0.2825, "estimated": false, "rank": 1 },
    { "feature": "cigsPerDay", "label": "Cigarettes per day", "displayValue": "30",
      "shap": 0.4588, "direction": "increases", "share": 0.2087, "estimated": false, "rank": 2 },
    { "feature": "sysBP", "label": "Systolic BP", "displayValue": "168 mmHg",
      "shap": 0.4224, "direction": "increases", "share": 0.1921, "estimated": false, "rank": 3 }
  ],
  "remainder": { "count": 9, "shap": 0.5781 }
}
```

Check: CVD `-0.2728 + 0.621 + 0.4588 + 0.4224 + 0.5781 = 1.8075`.

Scenario 8 (70-year-old female, glucose 250, on BP medication, BP 146/88), top contributions:

| model | rawScore | probability | top 3 (shap) |
|---|---|---|---|
| diabetes | 8.4691 (base 0.0145) | >99% High | glucose +7.68, age +0.49, blood pressure +0.35 |
| cvd | 2.9982 (base -0.2728) | 74.8% High | age +1.52, glucose +0.90, BP medication +0.56 |

Its hypertension block is `High` with `sysExceeds: true`, `diaExceeds: false` (146/88).

## Chart guidance (frontend)

- Hypertension has no model: draw the `rule` block (value vs threshold, e.g. two gauges or a text line), no bars.
- For diabetes and CVD draw horizontal bars from `contributions` (already sorted), or a **waterfall from `baseValue`
  to `rawScore`**: start at `baseValue`, add each contribution in order, then add a final "other (N features)" step for
  `remainder.shap`, ending at `rawScore`.
- Colour: **red = increases risk**, **blue = decreases risk** (use `direction`, not the sign of a colour scale).
- Put an asterisk after the label when `estimated` is true, with a footnote ("estimated from defaults, not measured"),
  and optionally the reasons from `meta.estimatedFields`.
- Show `label` on the axis and `displayValue` next to it.
- Footnote: "Bars are in model-score (log-odds) space; the percentage shown is calibrated, so bar lengths are not
  percentage points."
- Use `probabilityLabel` for the headline percentage (`<1%`, `>99%`), not the raw number.
- If `consistentWithStored === false`, show a "re-run prediction" prompt; if `null`, no prediction has been run yet.
- `meta.warnings` (for example `age_outside_training_range`, `reported_prior_diabetes`) should stay visible.

## Implementation

`app/routers/screening_explanation.py` (route, auth, errors), `app/services/explanation.py` (aggregation, labels,
shares, remainder, consistency check), and `HealthScreeningPredictor.explain_detail()` (raw margin and base value per
model; `predict()` is unchanged and its output is byte-identical, which a test checks). Typical latency is about
25 ms warm.
