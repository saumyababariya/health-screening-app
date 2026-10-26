# Clinical Intake & Feature Schema Specification

This document defines the locked, authoritative schema for patient identity and clinical intake features shared across the ASHA Health Screening frontend, FastAPI backend, and ML inference pipeline.

---

## 1. Patient Identity Fields (Non-ML Data)

> [!IMPORTANT]
> Patient identity fields are used exclusively for record-keeping, identification, and reporting. **Patient identity fields MUST NEVER enter the ML feature vectors or SHAP explanations.**

| Field Name | Type | Unit / Format | Description | Pathway Usage |
| :--- | :--- | :--- | :--- | :--- |
| `patient_id` | String (Optional) | UUID / Alphanumeric | Unique patient identifier | Administrative / DB |
| `name` | String (Optional) | Text | Patient full name | Administrative / UI |
| `aadhaar` | String (Optional) | 12-digit string / Hash | Patient Aadhaar identification | Administrative / Auth |
| `asha_worker_id` | String (Optional) | UUID / Alphanumeric | Identifying ASHA worker ID | Administrative / Audit |

---

## 2. Clinical Intake Fields (ML & Rule Pathway Features)

### A. Demographic & Self-Reported Metrics
| Field Name | Type | Unit | Sane Valid Range | Categories / Allowed Values | Pathway Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `gender` | String (Literal) | - | Categorical | `"Female"`, `"Male"`, `"Other"` | Diabetes Model |
| `sex` | Integer (Optional) | - | `0` or `1` | `0` (Female/Other), `1` (Male) | CVD Model |
| `age` | Float / Integer | Years | `1` to `120` | Numeric | Diabetes & CVD Models |
| `heart_disease` | Integer | Binary | `0` or `1` | `0` (No), `1` (Yes) | Diabetes Model |
| `smoking_history` | String (Literal) | - | Categorical | `"No Info"`, `"current"`, `"ever"`, `"former"`, `"never"`, `"not current"` *(exact 6 verbatim)* | Diabetes Model |
| `currentSmoker` | Integer (Optional) | Binary | `0` or `1` | `0` (No), `1` (Yes) | CVD Model |
| `cigsPerDay` | Float (Optional) | Cigarettes/Day | `0.0` to `120.0` | Numeric (Default `0.0` if not a current smoker) | CVD Model |
| `BPMeds` | Integer | Binary | `0` or `1` | `0` (No), `1` (Yes) | CVD Model |

### B. Physiological Measurements
| Field Name | Type | Unit | Sane Valid Range | Description | Pathway Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `sysBP` | Float | mmHg | `50.0` to `260.0` | Systolic Blood Pressure | Hypertension Rule & CVD Model |
| `diaBP` | Float | mmHg | `30.0` to `180.0` | Diastolic Blood Pressure | Hypertension Rule & CVD Model |
| `bmi` | Float | kg/m² | `10.0` to `75.0` | Body Mass Index (Diabetes) | Diabetes Model |
| `BMI` | Float (Optional) | kg/m² | `10.0` to `75.0` | Body Mass Index (CVD, synced from `bmi` if omitted) | CVD Model |
| `blood_glucose_level` | Float | mg/dL | `40.0` to `600.0` | Blood Glucose Level (Diabetes) | Diabetes Model |
| `glucose` | Float (Optional) | mg/dL | `40.0` to `600.0` | Blood Glucose Level (CVD, synced from `blood_glucose_level` if omitted) | CVD Model |
| `heartRate` | Float | bpm | `30.0` to `240.0` | Resting Heart Rate | CVD Model |

---

## 3. Categorical Values Locking

### Gender Categories (Diabetes)
- `"Female"`
- `"Male"`
- `"Other"`

### Smoking History Categories (Diabetes — Verbatim exact 6 values)
- `"No Info"`
- `"current"`
- `"ever"`
- `"former"`
- `"never"`
- `"not current"`

---

## 4. Derived & Inter-Pipeline Rule Mapping

1. **Hypertension Rule**:
   $$\text{hypertension} = \begin{cases} 1 & \text{if } \text{sysBP} \ge 140 \text{ OR } \text{diaBP} \ge 90 \\ 0 & \text{otherwise} \end{cases}$$
   - Passed into **Diabetes Model** as `hypertension`.
   - Passed into **CVD Model** as `prevalentHyp`.

2. **Diabetes Prediction**:
   - $\text{diabetes} \in \{0, 1\}$ predicted by Diabetes Model.
   - Passed into **CVD Model** as `diabetes`.

3. **Field Auto-Syncing (CVD Aliases)**:
   - `sex`: Auto-derived from `gender` (`1` for `"Male"`, `0` for `"Female"`/`"Other"`) if omitted.
   - `BMI`: Auto-synced from `bmi` if omitted.
   - `glucose`: Auto-synced from `blood_glucose_level` if omitted.
   - `currentSmoker`: Auto-derived from `smoking_history` (`1` if `"current"` or `"ever"`, else `0`) if omitted.
   - `cigsPerDay`: Defaults to `0.0` if omitted or if `currentSmoker` is `0`.
