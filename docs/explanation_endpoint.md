# Screening Explanation API Documentation

## Overview

The Screening Explanation API provides doctors and supervisors with transparent, clinically interpretable explanations for Chronic Non-Communicable Disease (NCD) screening results. It breaks down model risk scores into feature-level contributions using SHAP (SHapley Additive exPlanations) for machine-learned models (Diabetes and Cardiovascular Disease) and deterministic clinical rules for Hypertension.

---

## Endpoint Specification

- **Method:** `GET`
- **Route:** `/api/screenings/{screening_id}/explanation`
- **Access Control:** Requires an authenticated user with the `SUPERVISOR` role.
  - Unauthenticated requests return `HTTP 401 Unauthorized`.
  - Authenticated ASHA-role requests return `HTTP 403 Forbidden`.

### Query Parameters

| Parameter | Type | Default | Constraints | Description |
| :--- | :--- | :--- | :--- | :--- |
| `limit` | integer | `10` | `1 <= limit <= 50` | Maximum number of feature contributions returned per disease, ranked by absolute SHAP magnitude. |

---

## Response Schema

### Top-Level Object (`ScreeningExplanationResponse`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `screening_id` | string | Unique screening identifier (`S-XXXX`). |
| `patient_id` | string | Associated patient identifier (`P-XXXX`). |
| `disclaimer` | string | Mandated clinical screening disclaimer: *"This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing."* |
| `explanation_status` | string | Aggregate status: `"available"`, `"partially_available"`, or `"unavailable"`. |
| `hypertension` | object (`DiseaseExplanation`) | Rule-based explanation for hypertension. |
| `diabetes` | object (`DiseaseExplanation`) | Tree SHAP explanation for the calibrated diabetes model. |
| `cardiovascular` | object (`DiseaseExplanation`) | Linear SHAP explanation for the calibrated cardiovascular model. |
| `estimated_fields` | list of objects | Imputed or estimated intake fields with `{field, value, reason}` metadata. |
| `reported_history` | object | Self-reported prior clinical history flags (`diabetes`, `hypertension`, `heart_disease`). |

---

## Disease Explanation Object (`DiseaseExplanation`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `disease` | string | Disease identifier: `"hypertension"`, `"diabetes"`, or `"cardiovascular"`. |
| `risk_level` | string \| null | Assigned risk category: `"Low"`, `"Medium"`, `"High"`, or `null` if unassessed. |
| `probability` | float \| null | Model predicted probability on a 0–100 scale (or `null` for rule-based hypertension). |
| `method` | string | Evaluation mechanism: `"rule"` (hypertension) or `"ml_model"` (diabetes/CVD). |
| `model_version` | string \| null | Model version string (`"2.0.0"` or `"rule"`). |
| `status` | string | Explanation availability: `"available"` or `"unavailable"`. |
| `unavailable_reason` | string \| null | Reason if explanation cannot be computed (e.g. pediatric age, missing predictions, missing fields). |
| `rule_details` | object \| null | Rule evaluation breakdown (only populated for `hypertension`). |
| `contributions` | list (`FeatureContribution`) | Up to `limit` feature contributions ordered by absolute SHAP magnitude. |
| `summary_factors` | list of strings | Top clinical factor summaries in plain language. |
| `message` | string \| null | Explanatory notes on the underlying evaluation method. |

---

### Hypertension Rule Details (`HypertensionRuleDetails`)

Hypertension is not evaluated by an ML model and does not use SHAP. It follows the clinical rule: $sysBP \ge 140\text{ mmHg} \lor diaBP \ge 90\text{ mmHg}$.

| Field | Type | Description |
| :--- | :--- | :--- |
| `systolic_bp` | float \| null | Patient's recorded systolic blood pressure (mmHg). |
| `diastolic_bp` | float \| null | Patient's recorded diastolic blood pressure (mmHg). |
| `systolic_threshold` | float | Clinical threshold: `140.0` mmHg. |
| `diastolic_threshold` | float | Clinical threshold: `90.0` mmHg. |
| `systolic_threshold_met` | boolean | `true` if `systolic_bp >= 140.0`. |
| `diastolic_threshold_met` | boolean | `true` if `diastolic_bp >= 90.0`. |
| `threshold_met` | boolean | `true` if systolic or diastolic threshold is met. |

---

### Feature Contribution Object (`FeatureContribution`)

For Diabetes and CVD, feature importance is calculated using exact SHAP log-odds contributions:

| Field | Type | Description |
| :--- | :--- | :--- |
| `feature` | string | Canonical model feature name (e.g. `"blood_glucose_level"`, `"bmi"`, `"age"`). |
| `label` | string | Human-readable clinical label (e.g. `"Blood Glucose Level"`). |
| `observed_value` | any \| null | Patient's raw clinical value (e.g. `120.0` mg/dL, `28.1` kg/m², `55` years). |
| `scaled_value` | float \| null | Standardized input value: `(observed - mean) / scale`. |
| `shap_value` | float | Signed SHAP log-odds contribution (positive pushes risk upward, negative reduces risk). |
| `direction` | string | `"increases_risk"` ($> 0$), `"decreases_risk"` ($< 0$), or `"neutral"` ($= 0$). |
| `description` | string | Cautious interpretation string: *"[Label] pushes model risk score upward (+X.XXXX)"*. |

---

## Example Response

```json
{
  "screening_id": "S-1001",
  "patient_id": "P-4001",
  "disclaimer": "This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.",
  "explanation_status": "available",
  "hypertension": {
    "disease": "hypertension",
    "risk_level": "High",
    "probability": null,
    "method": "rule",
    "model_version": "rule",
    "status": "available",
    "unavailable_reason": null,
    "rule_details": {
      "systolic_bp": 145.0,
      "diastolic_bp": 88.0,
      "systolic_threshold": 140.0,
      "diastolic_threshold": 90.0,
      "systolic_threshold_met": true,
      "diastolic_threshold_met": false,
      "threshold_met": true
    },
    "contributions": [],
    "summary_factors": [
      "Systolic blood pressure (145.0 mmHg) meets or exceeds the 140 mmHg threshold"
    ],
    "message": "Hypertension risk is evaluated deterministically using clinical blood pressure thresholds (systolic >= 140 mmHg or diastolic >= 90 mmHg). No SHAP values apply."
  },
  "diabetes": {
    "disease": "diabetes",
    "risk_level": "Medium",
    "probability": 15.4,
    "method": "ml_model",
    "model_version": "2.0.0",
    "status": "available",
    "unavailable_reason": null,
    "rule_details": null,
    "contributions": [
      {
        "feature": "blood_glucose_level",
        "label": "Blood Glucose Level",
        "observed_value": 145.0,
        "scaled_value": 0.8122,
        "shap_value": 0.452109,
        "direction": "increases_risk",
        "description": "Blood Glucose Level pushes model risk score upward (+0.4521)"
      },
      {
        "feature": "age",
        "label": "Age",
        "observed_value": 52,
        "scaled_value": 0.3541,
        "shap_value": 0.184321,
        "direction": "increases_risk",
        "description": "Age pushes model risk score upward (+0.1843)"
      },
      {
        "feature": "bmi",
        "label": "Body Mass Index",
        "observed_value": 24.5,
        "scaled_value": -0.4201,
        "shap_value": -0.112045,
        "direction": "decreases_risk",
        "description": "Body Mass Index pushes model risk score downward (-0.1120)"
      }
    ],
    "summary_factors": [
      "Blood Glucose Level (145.0 mg/dL)",
      "Age (52 Years)"
    ],
    "message": "Feature contributions computed using Tree SHAP in model log-odds space."
  },
  "cardiovascular": {
    "disease": "cardiovascular",
    "risk_level": "Low",
    "probability": 8.2,
    "method": "ml_model",
    "model_version": "2.0.0",
    "status": "available",
    "unavailable_reason": null,
    "rule_details": null,
    "contributions": [
      {
        "feature": "sysBP",
        "label": "Systolic Blood Pressure",
        "observed_value": 145.0,
        "scaled_value": 0.5829,
        "shap_value": 0.124501,
        "direction": "increases_risk",
        "description": "Systolic Blood Pressure pushes model risk score upward (+0.1245)"
      }
    ],
    "summary_factors": [
      "Systolic Blood Pressure (145.0 mmHg)"
    ],
    "message": "Feature contributions computed using linear SHAP (coefficients * scaled inputs)."
  }
}
```

---

## Error and Edge Case Handling

1. **Missing Screening ID (404):**
   ```json
   { "detail": "Screening not found" }
   ```
2. **Pediatric Cases (`age < 18`):**
   - Diabetes and CVD models report `status: "unavailable"` and `unavailable_reason: "Pediatric screening: models are trained and calibrated for adults (age >= 18) only."`.
3. **Missing Prediction Rows:**
   - If predictions have not yet been evaluated for the screening, the endpoint returns `status: "unavailable"` and `unavailable_reason: "Prediction record not found for [disease]. Run screening prediction first."`.
4. **Invalid Query Parameters (422):**
   - Supplying `limit < 1` or `limit > 50` returns `HTTP 422 Unprocessable Entity`.
