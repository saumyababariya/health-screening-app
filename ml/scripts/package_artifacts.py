"""
Package Production Artifacts (Week 5 — Task 4)
This script bundles the preprocessing objects and trained models into
single, self-contained artifacts for production inference.
"""
import os
import joblib

def main():
    # 1. Diabetes Artifact
    diabetes_data_path = os.path.join("ml", "data", "processed", "diabetes_processed.pkl")
    diabetes_model_path = os.path.join("ml", "scripts", "results", "diabetes_tuned_model.pkl")
    
    print(f"Loading Diabetes data from {diabetes_data_path}")
    diabetes_data = joblib.load(diabetes_data_path)
    print(f"Loading Diabetes model from {diabetes_model_path}")
    diabetes_model = joblib.load(diabetes_model_path)
    
    # We identify the model type (RandomForest => 'tree')
    diabetes_explainer_type = "tree" if "RandomForest" in str(type(diabetes_model)) or "XGB" in str(type(diabetes_model)) else "linear"

    diabetes_artifact = {
        "model": diabetes_model,
        "encoder": diabetes_data.get("encoder"),
        "scaler": diabetes_data.get("scaler"),
        "logical_features": diabetes_data["logical_features"],
        "encoded_feature_order": diabetes_data["encoded_feature_order"],
        "target": diabetes_data["target"],
        "model_name": type(diabetes_model).__name__,
        "shap_explainer_type": diabetes_explainer_type
    }
    
    os.makedirs(os.path.join("backend", "app", "ml", "artifacts"), exist_ok=True)
    diabetes_artifact_path = os.path.join("backend", "app", "ml", "artifacts", "diabetes_artifact.pkl")
    joblib.dump(diabetes_artifact, diabetes_artifact_path)
    print(f"Saved Diabetes artifact to {diabetes_artifact_path}")
    
    # 2. CVD Artifact
    cvd_data_path = os.path.join("ml", "data", "processed", "cvd_processed.pkl")
    cvd_model_path = os.path.join("ml", "scripts", "results", "cvd_tuned_model.pkl")
    
    print(f"\nLoading CVD data from {cvd_data_path}")
    cvd_data = joblib.load(cvd_data_path)
    print(f"Loading CVD model from {cvd_model_path}")
    cvd_model = joblib.load(cvd_model_path)
    
    cvd_explainer_type = "tree" if "RandomForest" in str(type(cvd_model)) or "XGB" in str(type(cvd_model)) else "linear"

    cvd_artifact = {
        "model": cvd_model,
        "imputer": cvd_data.get("imputer"),
        "scaler": cvd_data.get("scaler"),
        "logical_features": cvd_data["logical_features"],
        "encoded_feature_order": cvd_data["encoded_feature_order"],
        "target": cvd_data.get("target", "TenYearCHD"),
        "model_name": type(cvd_model).__name__,
        "shap_explainer_type": cvd_explainer_type
    }
    
    cvd_artifact_path = os.path.join("backend", "app", "ml", "artifacts", "cvd_artifact.pkl")
    joblib.dump(cvd_artifact, cvd_artifact_path)
    print(f"Saved CVD artifact to {cvd_artifact_path}")
    
    print("\nPackaging complete!")

if __name__ == "__main__":
    main()
