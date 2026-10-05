# ASHA Health Screening ML Pipeline

## Overview
This document describes the production Machine Learning pipeline for the ASHA Health Screening project. The system uses a three-stage prediction chain to evaluate health risks based on raw patient data.

## Important Medical Safety Notice
This is a screening and decision-support ML system. The model-predicted risks do not constitute a diagnosis, confirmed disease, or medical certainty. The system outputs screening predictions and probabilities to assist in health screening workflows.

## Patient Identity (Aadhaar) Separation
Aadhaar is strictly used as a patient identity and linking field. It is **never** passed into the Diabetes or CVD models, is not used for SHAP explanations, and is not included as a predictive feature in any ML artifact. Patient identity is kept completely separate from the ML prediction features.

## Three-Stage Prediction Flow

1. **Hypertension Rule**
2. **Diabetes Model Prediction**
3. **CVD (Cardiovascular Disease) Model Prediction**

### Stage 1: Hypertension Rule
The pipeline applies a deterministic medical rule to calculate hypertension.
- **Rule**: `sysBP >= 140 OR diaBP >= 90`
- If true, hypertension = 1 (Positive)
- Otherwise, hypertension = 0 (Negative)
- The calculated result is used downstream; user-supplied subjective hypertension inputs are overridden by this rule.

### Stage 2: Diabetes Model
The Diabetes model takes 7 logical features (including the calculated hypertension rule result) and predicts the risk of diabetes.
- **Features**: `gender`, `age`, `hypertension`, `heart_disease`, `smoking_history`, `bmi`, `blood_glucose_level`
- **Output**: Predicted class (0 or 1) and positive-class probability.

### Stage 3: CVD Model
The CVD model takes 12 logical features to predict the 10-year risk of coronary heart disease. It uses the hypertension result from Stage 1 as `prevalentHyp` and the prediction from Stage 2 as `diabetes`.
- **Features**: `age`, `sex`, `currentSmoker`, `cigsPerDay`, `BPMeds`, `prevalentHyp` (from Stage 1), `diabetes` (from Stage 2), `sysBP`, `diaBP`, `BMI`, `heartRate`, `glucose`
- **Output**: Predicted class (0 or 1) and positive-class probability.

## Preprocessing Approach
The production inference pipeline reuses the fitted preprocessing objects (imputers, encoders, scalers) saved from the training phase.
- **Diabetes**: Reuses the saved `OneHotEncoder` and `StandardScaler`.
- **CVD**: Reuses the saved `SimpleImputer` and `StandardScaler`.
The feature order fed into the models matches the exact `encoded_feature_order` used during training.

## SHAP Explanations
We utilize SHAP (SHapley Additive exPlanations) to provide feature-level explanations for the model predictions. 
- For tree-based models (e.g., Random Forest, XGBoost), we use `shap.TreeExplainer`.
- The explainer is instantiated dynamically at inference time using the packaged model to maintain artifact portability.
- The output details which features contributed to pushing the prediction toward or away from the positive class. It does not establish causal relationships.

## Artifact Locations
The production, self-contained artifacts are bundled and stored in:
- `backend/app/ml/artifacts/diabetes_artifact.pkl`
- `backend/app/ml/artifacts/cvd_artifact.pkl`

Each artifact contains the trained model (Random Forest), necessary preprocessing objects, feature schemas, and the target name.
