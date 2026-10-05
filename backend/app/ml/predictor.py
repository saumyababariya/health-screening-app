"""
ML Predictor Module (Week 5 )
Handles inference and SHAP generation for Diabetes and CVD models.
"""
import os
import joblib
import pandas as pd
import numpy as np
import shap
from .rules import calculate_hypertension

class HealthScreeningPredictor:
    def __init__(self, artifacts_dir: str = None):
        if artifacts_dir is None:
            artifacts_dir = os.path.join(os.path.dirname(__file__), "artifacts")
            
        self.diabetes_artifact_path = os.path.join(artifacts_dir, "diabetes_artifact.pkl")
        self.cvd_artifact_path = os.path.join(artifacts_dir, "cvd_artifact.pkl")
        
        self.diabetes_artifact = None
        self.cvd_artifact = None
        
        self.diabetes_explainer = None
        self.cvd_explainer = None

    def load_artifacts(self):
        if not os.path.exists(self.diabetes_artifact_path):
            raise FileNotFoundError(f"Diabetes artifact not found at {self.diabetes_artifact_path}")
        if not os.path.exists(self.cvd_artifact_path):
            raise FileNotFoundError(f"CVD artifact not found at {self.cvd_artifact_path}")
            
        self.diabetes_artifact = joblib.load(self.diabetes_artifact_path)
        self.cvd_artifact = joblib.load(self.cvd_artifact_path)
        
        # Initialize SHAP explainers (creating them lazily or ahead of time)
        # Using tree explainer as defined by the packaging script for Random Forest models
        diab_model = self.diabetes_artifact["model"]
        if self.diabetes_artifact["shap_explainer_type"] == "tree":
            self.diabetes_explainer = shap.TreeExplainer(diab_model)
        else:
            self.diabetes_explainer = shap.LinearExplainer(diab_model, None) # Fallback, though we know it's RF
            
        cvd_model = self.cvd_artifact["model"]
        if self.cvd_artifact["shap_explainer_type"] == "tree":
            self.cvd_explainer = shap.TreeExplainer(cvd_model)
        else:
            self.cvd_explainer = shap.LinearExplainer(cvd_model, None)

    def _prepare_diabetes_features(self, input_data: dict) -> pd.DataFrame:
        """Prepare features for the diabetes model."""
        required = ["gender", "age", "hypertension", "heart_disease", "smoking_history", "bmi", "blood_glucose_level"]
        for f in required:
            if f not in input_data:
                raise ValueError(f"Missing required diabetes feature: {f}")
                
        # Create DataFrame
        df = pd.DataFrame([input_data])
        
        # We need to process according to the artifact's encoder/scaler
        encoder = self.diabetes_artifact["encoder"]
        scaler = self.diabetes_artifact["scaler"]
        feature_order = self.diabetes_artifact["encoded_feature_order"]
        
        # Categorical features
        cat_features = ["gender", "smoking_history"]
        encoded_cats = encoder.transform(df[cat_features])
        encoded_df = pd.DataFrame(encoded_cats, columns=encoder.get_feature_names_out(cat_features))
        
        # Numerical features
        num_features = ["age", "hypertension", "heart_disease", "bmi", "blood_glucose_level"]
        
        # Combine
        combined_df = pd.concat([df[num_features].reset_index(drop=True), encoded_df.reset_index(drop=True)], axis=1)
        
        # Ensure correct order and missing columns
        for col in feature_order:
            if col not in combined_df.columns:
                combined_df[col] = 0
        
        combined_df = combined_df[feature_order]
        
        # Scale
        scaled_values = scaler.transform(combined_df)
        final_df = pd.DataFrame(scaled_values, columns=feature_order)
        
        return final_df
        
    def _prepare_cvd_features(self, input_data: dict) -> pd.DataFrame:
        """Prepare features for the CVD model."""
        required = ["age", "sex", "currentSmoker", "cigsPerDay", "BPMeds", "prevalentHyp", 
                    "diabetes", "sysBP", "diaBP", "BMI", "heartRate", "glucose"]
        for f in required:
            if f not in input_data:
                raise ValueError(f"Missing required CVD feature: {f}")
                
        df = pd.DataFrame([input_data])
        feature_order = self.cvd_artifact["encoded_feature_order"]
        df = df[feature_order]
        
        imputer = self.cvd_artifact["imputer"]
        scaler = self.cvd_artifact["scaler"]
        
        imputed = imputer.transform(df)
        scaled = scaler.transform(imputed)
        
        final_df = pd.DataFrame(scaled, columns=feature_order)
        return final_df

    def predict(self, raw_data: dict, generate_shap: bool = False):
        """
        Three-stage prediction chain:
        1. Hypertension rule
        2. Diabetes prediction
        3. CVD prediction
        """
        if self.diabetes_artifact is None or self.cvd_artifact is None:
            self.load_artifacts()
            
        # 1. Calculate Hypertension
        sys_bp = raw_data.get("sysBP")
        dia_bp = raw_data.get("diaBP")
        if sys_bp is None or dia_bp is None:
             raise ValueError("sysBP and diaBP must be provided in raw_data")
             
        hypertension_result = calculate_hypertension(sys_bp, dia_bp)
        
        # Update raw data for downstream models (forcing the calculated value)
        raw_data["hypertension"] = hypertension_result
        raw_data["prevalentHyp"] = hypertension_result
        
        # 2. Predict Diabetes
        diab_features = self._prepare_diabetes_features(raw_data)
        diab_model = self.diabetes_artifact["model"]
        
        diab_pred = int(diab_model.predict(diab_features)[0])
        diab_prob = float(diab_model.predict_proba(diab_features)[0][1])
        
        # 3. Predict CVD
        # Force the diabetes result into the CVD input
        raw_data["diabetes"] = diab_pred
        
        cvd_features = self._prepare_cvd_features(raw_data)
        cvd_model = self.cvd_artifact["model"]
        
        cvd_pred = int(cvd_model.predict(cvd_features)[0])
        cvd_prob = float(cvd_model.predict_proba(cvd_features)[0][1])
        
        result = {
            "hypertension_rule_result": hypertension_result,
            "diabetes": {
                "predicted_class": diab_pred,
                "model_probability": diab_prob,
                "is_positive": diab_pred == 1
            },
            "cvd": {
                "predicted_class": cvd_pred,
                "model_probability": cvd_prob,
                "is_positive": cvd_pred == 1
            }
        }
        
        if generate_shap:
            # Diabetes SHAP
            diab_shap_values = self.diabetes_explainer.shap_values(diab_features)
            # Handle different shape outputs from shap_values
            if isinstance(diab_shap_values, list):
                diab_shap_val = diab_shap_values[1][0] # Positive class
            else:
                diab_shap_val = diab_shap_values[0] # Single class output or specific structure
                if diab_shap_val.ndim > 1:
                   # Try to get the right shape, depending on tree explainer output
                   diab_shap_val = diab_shap_val[:, 1] if diab_shap_val.shape[1] > 1 else diab_shap_val[:, 0]

            diab_shap_flat = diab_shap_val.flatten() if isinstance(diab_shap_val, np.ndarray) else diab_shap_val
            diab_contributions = []
            for i, col in enumerate(diab_features.columns):
                diab_contributions.append({
                    "feature": col,
                    "value": float(diab_features.iloc[0, i]),
                    "shap_value": float(diab_shap_flat[i])
                })
                
            # CVD SHAP
            cvd_shap_values = self.cvd_explainer.shap_values(cvd_features)
            if isinstance(cvd_shap_values, list):
                cvd_shap_val = cvd_shap_values[1][0]
            else:
                cvd_shap_val = cvd_shap_values[0]

            cvd_shap_flat = cvd_shap_val.flatten() if isinstance(cvd_shap_val, np.ndarray) else cvd_shap_val
            cvd_contributions = []
            for i, col in enumerate(cvd_features.columns):
                cvd_contributions.append({
                    "feature": col,
                    "value": float(cvd_features.iloc[0, i]),
                    "shap_value": float(cvd_shap_flat[i])
                })
                
            result["diabetes"]["shap_explanations"] = diab_contributions
            result["cvd"]["shap_explanations"] = cvd_contributions
            
        return result
