# Offline (edge) scoring

Status: Task 8. The models are screening and decision-support tools, not diagnostic tools.

## 1. Architecture

```
phone (offline)                         server (after sync)
screening form ─► edge scorer (JS) ─►   POST /api/screenings/{id}/predict
   instant risk bands + probabilities     recomputes with the same models, is AUTHORITATIVE,
   meta.source = "edge"                   adds SHAP factors, saves predictions
```

* `edge/src` evaluates the frozen v2 models in plain JavaScript with no dependencies and no network.
* `edge/assets/edge_models.json` holds everything it needs: tree ensemble, scalers, calibrators, thresholds, adapter
  rules, recommendation text (taken from the real `build_result_cards`, not retyped).
* The server result replaces the edge result after sync. Edge results are never the record of truth.
* Explanations (SHAP factors) are **not** computed offline: `factors` is `[]` for diabetes and CVD and
  `meta.explanationPending` is `true`. Hypertension is a fixed rule, so its factor text is reproduced exactly.

## 2. Parity guarantee

For any screening the scorer produces the same `riskLevel`, `probability`, `probabilityLabel`, `method`,
`recommendation`, hypertension factors and `meta` (estimatedFields, assumptions, warnings, reportedHistory,
modelVersion) as the Python adapter + predictor + `build_result_cards`, and the same error codes and fields.

* Unrounded calibrated probabilities agree to within **1e-6** (tested; observed difference is ~0 for diabetes and
  ~1e-16 for CVD). Tree thresholds and leaf values are float32 and the feature value is rounded with `Math.fround`,
  exactly like xgboost; the margin is accumulated and passed through the sigmoid in float32. This matters because the
  isotonic calibrator has slopes up to ~45,000.
* Python `round(x, 1)` is round-half-even, JS `toFixed`/`Math.round` are not; `edge/src/pyfmt.js` reproduces Python
  (including exact `.x5` ties) and is tested against 2,900 Python-generated values.
* Golden cases: 440+ (demo scenarios, training-split records turned back into screening-form records, age / BP /
  glucose boundaries, records just below and above `t_screen` and `t_high` for both models, error cases, adapter
  corner cases). Expected values come from the real Python chain, never from JS.

## 3. Regenerate

Use the backend interpreter (it has the backend packages). From the repo root:

```
E:/semextra/ASHA/venv-backend/Scripts/python.exe ml/scripts/export_edge_assets.py   # edge/assets/edge_models.json
E:/semextra/ASHA/venv-backend/Scripts/python.exe ml/scripts/make_edge_golden.py     # edge/tests/golden_screenings.json
cd edge && node --test "tests/*.test.js"
```

Re-run both generators whenever the v2 artifacts, `screening_adapter.py`, `predict.py` (recommendation text, rounding,
hypertension factors) or `ClinicalIntake` bounds change. `ml/tests/test_edge_assets.py` fails with a clear message
if the committed asset no longer matches a fresh export, if the source hashes differ, or if the golden values drift.
(Node 22+ does not accept a bare directory for `node --test`, hence the glob.)

## 4. API

```js
import { createScorer, EdgeScoreError } from "./edge/src/index.js";
import assets from "./edge/assets/edge_models.json" with { type: "json" }; // or fetch + JSON.parse

const scorer = createScorer(assets);
try {
  const result = scorer.score({
    gender: "Male", age: 58, smoking_history: "current", cigarettes_per_day: 30,
    on_bp_medication: "no", prev_cvd: "no", systolic_bp: 168, diastolic_bp: 102,
    blood_glucose: 118, bmi: 27,
  });
  // result.hypertension / result.diabetes / result.cvd: { diseaseName, riskLevel, probability (0-100),
  //   probabilityLabel, method, factors, recommendation }
  // result.meta: { source: "edge", estimatedFields, assumptions, warnings, reportedHistory,
  //   explanationPending: true, modelVersion }
} catch (e) {
  if (e instanceof EdgeScoreError) { /* e.code: "missing_fields" | "not_eligible_age" | "invalid_values"; e.fields */ }
}
```

Input fields: `gender, smoking_history, on_bp_medication, prev_cvd, prev_diabetes, prev_hypertension, systolic_bp,
diastolic_bp, blood_glucose, age, bmi, height, weight` and optional `heart_rate, cigarettes_per_day`. The input object is
never modified. `scorer.scoreRaw(screening)` returns the unrounded probabilities (used by tests).

## 5. Integration (Saumya)

1. Copy `edge/src/` and `edge/assets/edge_models.json` into `frontend/src/edge/`.
2. `import { createScorer } from "./edge/src/index.js"`, build the scorer once at app start (load ~2-8 ms), call `score()`
   when the form is saved offline.
3. Show an "estimated" badge for every entry in `meta.estimatedFields` (heart rate and cigarettes/day fallbacks,
   BMI computed from height/weight).
4. Show a banner when any value in `meta.reportedHistory` is `true` ("Patient reports a prior diagnosis. This screening
   result is not a diagnosis. Refer for clinical management.").
5. Mark edge results as provisional (`meta.source === "edge"`, `explanationPending`), and **replace the whole result with
   the server response after sync**.
6. Handle `EdgeScoreError` the same way as the server's 422 bodies.

## 6. Limits

* No offline explanations (SHAP factors) for diabetes and CVD; they arrive with the server result.
* The scorer is only as current as the copied assets: ship the asset version with the app and compare
  `meta.modelVersion` with the server's after sync; a mismatch means the server result wins (it always does).
* Same model limits as the server: trained on adults, ages 32-70 for CVD, not validated on Indian field data.

## 7. Why JS evaluation instead of TFLite

The diabetes model is a 300-tree XGBoost ensemble and CVD is a logistic regression; neither is a neural network.
Converting them to TFLite would add a converter chain, a native runtime and a large binary, and the conversion would
change float behaviour (and so risk bands near thresholds). Walking the trees in JS needs ~160 KB of JSON (49 KB gzipped),
no dependency, runs in a web app / PWA / React Native alike, takes ~0.03 ms per score, and can be verified bit-for-bit
against the server.
