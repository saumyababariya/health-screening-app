"""
Retrain Diabetes and CVD RandomForest models under controlled scikit-learn 1.6.1 environment.
Reuses exact processed dataset artifacts and specified hyperparameters.
"""
import os
import json
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
)

RANDOM_STATE = 42

RF_PARAMS = {
    "n_estimators": 100,
    "min_samples_split": 5,
    "min_samples_leaf": 1,
    "max_features": None,
    "max_depth": 30,
    "class_weight": "balanced_subsample",
    "random_state": RANDOM_STATE,
    "n_jobs": -1,
}

def calculate_metrics(y_true, y_pred, y_prob):
    return {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_true, y_prob)),
    }

def retrain_diabetes():
    data_path = os.path.join("ml", "data", "processed", "diabetes_processed.pkl")
    print(f"Loading processed diabetes artifact from: {data_path}")
    dataset = joblib.load(data_path)

    X_train = dataset["X_train"]
    y_train = dataset["y_train"]
    X_test = dataset["X_test"]
    y_test = dataset["y_test"]

    y_train_arr = y_train.values if isinstance(y_train, (pd.Series, pd.DataFrame)) else y_train
    y_test_arr = y_test.values if isinstance(y_test, (pd.Series, pd.DataFrame)) else y_test

    print("Fitting Diabetes RandomForestClassifier with controlled scikit-learn 1.6.1...")
    model = RandomForestClassifier(**RF_PARAMS)
    model.fit(X_train, y_train_arr)

    preds = model.predict(X_test)
    probs = model.predict_proba(X_test)[:, 1]
    metrics = calculate_metrics(y_test_arr, preds, probs)

    print(f"Diabetes Test Metrics (1.6.1): {metrics}")

    # Save tuned model pkl
    model_pkl_path = os.path.join("ml", "scripts", "results", "diabetes_tuned_model.pkl")
    joblib.dump(model, model_pkl_path)
    print(f"Saved tuned model to {model_pkl_path}")

    # Update JSON results
    json_path = os.path.join("ml", "scripts", "results", "diabetes_model_results.json")
    if os.path.exists(json_path):
        with open(json_path, "r") as f:
            res = json.load(f)
        res["tuned_model_metrics"]["test"] = metrics
        res["sklearn_version"] = "1.6.1"
        with open(json_path, "w") as f:
            json.dump(res, f, indent=4)
        print(f"Updated JSON results at {json_path}")

    return metrics

def retrain_cvd():
    data_path = os.path.join("ml", "data", "processed", "cvd_processed.pkl")
    print(f"\nLoading processed CVD artifact from: {data_path}")
    dataset = joblib.load(data_path)

    X_train = dataset["X_train"]
    y_train = dataset["y_train"]
    X_test = dataset["X_test"]
    y_test = dataset["y_test"]

    y_train_arr = y_train.values if isinstance(y_train, (pd.Series, pd.DataFrame)) else y_train
    y_test_arr = y_test.values if isinstance(y_test, (pd.Series, pd.DataFrame)) else y_test

    print("Fitting CVD RandomForestClassifier with controlled scikit-learn 1.6.1...")
    model = RandomForestClassifier(**RF_PARAMS)
    model.fit(X_train, y_train_arr)

    preds = model.predict(X_test)
    probs = model.predict_proba(X_test)[:, 1]
    metrics = calculate_metrics(y_test_arr, preds, probs)

    print(f"CVD Test Metrics (1.6.1): {metrics}")

    # Save tuned model pkl
    model_pkl_path = os.path.join("ml", "scripts", "results", "cvd_tuned_model.pkl")
    joblib.dump(model, model_pkl_path)
    print(f"Saved tuned model to {model_pkl_path}")

    # Update JSON results
    json_path = os.path.join("ml", "scripts", "results", "cvd_model_results.json")
    if os.path.exists(json_path):
        with open(json_path, "r") as f:
            res = json.load(f)
        res["tuned_model_metrics"]["test"] = metrics
        res["sklearn_version"] = "1.6.1"
        with open(json_path, "w") as f:
            json.dump(res, f, indent=4)
        print(f"Updated JSON results at {json_path}")

    return metrics

if __name__ == "__main__":
    diab_m = retrain_diabetes()
    cvd_m = retrain_cvd()
