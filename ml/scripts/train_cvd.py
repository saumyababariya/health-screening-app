"""
CVD Model Training Pipeline (Week 5 — Task 3)
=================================================
This script loads the preprocessed CVD dataset artifact, performs 5-fold 
Stratified Cross-Validation on baseline models (Logistic Regression, Random 
Forest, XGBoost), evaluates baseline models on the untouched test set, selects 
the top candidate based on positive class (CHD=1) detection metrics, 
tunes hyperparameters using RandomizedSearchCV (cv=5, scoring='recall'), 
evaluates the tuned model on the test set, and saves results to JSON 
and PKL files.
"""

import os
import json
import joblib
import numpy as np
import pandas as pd

from sklearn.base import clone
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from xgboost import XGBClassifier

from sklearn.model_selection import StratifiedKFold, RandomizedSearchCV
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
)

RANDOM_STATE = 42

def calculate_metrics(y_true, y_pred, y_prob):
    """Calculate binary evaluation metrics focusing on positive class (1)."""
    return {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, pos_label=1, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_true, y_prob)),
    }

def main():
    data_path = os.path.join("ml", "data", "processed", "cvd_processed.pkl")
    if not os.path.exists(data_path):
        raise FileNotFoundError(f"Processed dataset not found at {data_path}")

    print(f"Loading processed CVD artifact from: {data_path}")
    dataset = joblib.load(data_path)

    X_train = dataset["X_train"]
    y_train = dataset["y_train"]
    X_test = dataset["X_test"]
    y_test = dataset["y_test"]
    logical_features = dataset["logical_features"]
    target = dataset.get("target", "TenYearCHD")
    dataset_rs = dataset.get("random_state", RANDOM_STATE)

    print(f"X_train shape: {X_train.shape}")
    print(f"X_test shape: {X_test.shape}")
    print(f"Logical features ({len(logical_features)}): {logical_features}")
    print(f"Target: {target}")

    y_train_arr = y_train.values if isinstance(y_train, (pd.Series, pd.DataFrame)) else y_train
    y_test_arr = y_test.values if isinstance(y_test, (pd.Series, pd.DataFrame)) else y_test

    baseline_models = {
        "Logistic Regression": LogisticRegression(random_state=RANDOM_STATE, max_iter=1000),
        "Random Forest": RandomForestClassifier(random_state=RANDOM_STATE, n_jobs=-1),
        "XGBoost": XGBClassifier(random_state=RANDOM_STATE, eval_metric="logloss", n_jobs=-1),
    }

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    cv_results = {}
    test_results = {}

    print("\n--- Running 5-Fold Stratified Cross-Validation on Training Data ---")
    for model_name, model in baseline_models.items():
        print(f"Evaluating {model_name}...")
        fold_metrics = {"accuracy": [], "precision": [], "recall": [], "f1": [], "roc_auc": []}

        for train_idx, val_idx in skf.split(X_train, y_train_arr):
            X_tr = X_train[train_idx] if isinstance(X_train, np.ndarray) else X_train.iloc[train_idx]
            X_val = X_train[val_idx] if isinstance(X_train, np.ndarray) else X_train.iloc[val_idx]
            y_tr = y_train_arr[train_idx]
            y_val = y_train_arr[val_idx]

            fold_model = clone(model)
            fold_model.fit(X_tr, y_tr)

            preds = fold_model.predict(X_val)
            probs = fold_model.predict_proba(X_val)[:, 1]

            m = calculate_metrics(y_val, preds, probs)
            for k, v in m.items():
                fold_metrics[k].append(v)

        avg_cv = {k: float(np.mean(v)) for k, v in fold_metrics.items()}
        cv_results[model_name] = avg_cv

    print("\n--- Training Baseline Models on Full Training Set and Evaluating on Test Set ---")
    for model_name, model in baseline_models.items():
        model_copy = clone(model)
        model_copy.fit(X_train, y_train_arr)
        
        t_preds = model_copy.predict(X_test)
        t_probs = model_copy.predict_proba(X_test)[:, 1]

        t_metrics = calculate_metrics(y_test_arr, t_preds, t_probs)
        test_results[model_name] = t_metrics

    print("\n" + "=" * 128)
    print("BASELINE MODEL PERFORMANCE COMPARISON TABLE")
    print("=" * 128)
    header = (
        f"{'Model':<20} | {'CV Acc':<7} | {'CV Prec':<7} | {'CV Rec':<7} | {'CV F1':<7} | {'CV AUC':<7} | "
        f"{'Test Acc':<8} | {'Test Prec':<9} | {'Test Rec':<8} | {'Test F1':<7} | {'Test AUC':<8}"
    )
    print(header)
    print("-" * 128)
    for name in baseline_models.keys():
        cv = cv_results[name]
        t = test_results[name]
        row = (
            f"{name:<20} | {cv['accuracy']:.4f}  | {cv['precision']:.4f}  | {cv['recall']:.4f}  | {cv['f1']:.4f}  | {cv['roc_auc']:.4f}  | "
            f"{t['accuracy']:.4f}   | {t['precision']:.4f}    | {t['recall']:.4f}   | {t['f1']:.4f}  | {t['roc_auc']:.4f}"
        )
        print(row)
    print("=" * 128)

    best_model_name = max(
        baseline_models.keys(),
        key=lambda m: (cv_results[m]["recall"], cv_results[m]["roc_auc"])
    )
    print(f"\n[Selection Decision] Candidate Model for Tuning: {best_model_name}")
    print(f"Rationale: Chosen primarily for highest CV Recall ({cv_results[best_model_name]['recall']:.4f}) to detect CHD-risk cases, while considering ROC-AUC ({cv_results[best_model_name]['roc_auc']:.4f}).")

    print(f"\n--- Hyperparameter Tuning: {best_model_name} (RandomizedSearchCV) ---")
    if best_model_name == "Random Forest":
        tuning_base = RandomForestClassifier(random_state=RANDOM_STATE, n_jobs=-1)
        param_dist = {
            "n_estimators": [100, 200, 300],
            "max_depth": [10, 20, 30, None],
            "min_samples_split": [2, 5, 10],
            "min_samples_leaf": [1, 2, 4],
            "max_features": ["sqrt", "log2", None],
            "class_weight": [None, "balanced", "balanced_subsample"],
        }
    elif best_model_name == "XGBoost":
        tuning_base = XGBClassifier(random_state=RANDOM_STATE, eval_metric="logloss", n_jobs=-1)
        param_dist = {
            "n_estimators": [100, 200, 300],
            "max_depth": [3, 6, 9, 12],
            "learning_rate": [0.01, 0.05, 0.1, 0.2],
            "subsample": [0.7, 0.8, 0.9, 1.0],
            "colsample_bytree": [0.7, 0.8, 0.9, 1.0],
            "scale_pos_weight": [1, 2, 3, 5],
        }
    else:
        tuning_base = LogisticRegression(random_state=RANDOM_STATE, max_iter=1000)
        param_dist = {
            "C": [0.01, 0.1, 1.0, 10.0, 100.0],
            "solver": ["liblinear", "lbfgs"],
            "class_weight": [None, "balanced"],
        }

    random_search = RandomizedSearchCV(
        estimator=tuning_base,
        param_distributions=param_dist,
        n_iter=20,
        cv=skf,
        scoring="recall",
        random_state=RANDOM_STATE,
        n_jobs=-1,
        verbose=1,
    )

    random_search.fit(X_train, y_train_arr)

    best_tuned_model = random_search.best_estimator_
    raw_best_params = random_search.best_params_
    best_params = {}
    for k, v in raw_best_params.items():
        if isinstance(v, (np.integer, np.floating)):
            best_params[k] = v.item()
        elif v is None or isinstance(v, (int, float, str, bool)):
            best_params[k] = v
        else:
            best_params[k] = str(v)

    print(f"\nBest Tuning CV Recall Score: {random_search.best_score_:.4f}")
    print(f"Best Hyperparameters: {best_params}")

    tuned_preds = best_tuned_model.predict(X_test)
    tuned_probs = best_tuned_model.predict_proba(X_test)[:, 1]
    tuned_test_metrics = calculate_metrics(y_test_arr, tuned_preds, tuned_probs)

    baseline_selected_test = test_results[best_model_name]
    print("\n" + "=" * 90)
    print(f"TUNING COMPARISON FOR {best_model_name.upper()} ON UNTOUCHED TEST SET")
    print("=" * 90)
    print(f"{'Metric':<15} | {'Baseline Test':<15} | {'Tuned Test':<15} | {'Difference':<15}")
    print("-" * 90)
    
    metric_changes = {}
    for metric_key in ["accuracy", "precision", "recall", "f1", "roc_auc"]:
        b_val = baseline_selected_test[metric_key]
        t_val = tuned_test_metrics[metric_key]
        diff = t_val - b_val
        metric_changes[metric_key] = diff
        print(f"{metric_key.capitalize():<15} | {b_val:.4f}           | {t_val:.4f}          | {diff:+.4f}")
    print("=" * 90)
    
    print("\nInterpretation:")
    if metric_changes['recall'] > 0:
        print("Tuning improved the model's recall on the test set, demonstrating actual improvement in detecting CHD cases.")
    elif metric_changes['recall'] < 0:
        print("Tuning actually decreased test set recall compared to the baseline model. The CV performance improvements did not perfectly generalize to the untouched test set.")
    else:
        print("Test set recall remained unchanged after tuning.")

    output_dir = os.path.join("ml", "scripts", "results")
    os.makedirs(output_dir, exist_ok=True)

    json_path = os.path.join(output_dir, "cvd_model_results.json")
    results_data = {
        "dataset_information": {
            "target": target,
            "X_train_shape": list(X_train.shape),
            "X_test_shape": list(X_test.shape),
            "logical_features": logical_features,
            "encoded_feature_count": int(X_train.shape[1]),
            "random_state": dataset_rs,
        },
        "baseline_models": {
            model_name: {
                "cross_validation": cv_results[model_name],
                "test": test_results[model_name],
            }
            for model_name in baseline_models.keys()
        },
        "selected_model": best_model_name,
        "tuning_configuration": {
            "cv_folds": 5,
            "scoring": "recall",
            "random_state": RANDOM_STATE,
            "n_iter": 20,
            "best_params": best_params,
        },
        "tuned_model_metrics": {
            "test": tuned_test_metrics,
        },
        "baseline_vs_tuned_metric_changes": metric_changes
    }

    with open(json_path, "w") as f:
        json.dump(results_data, f, indent=4)
    print(f"\nSaved modeling results JSON to: {json_path}")

    model_pkl_path = os.path.join(output_dir, "cvd_tuned_model.pkl")
    joblib.dump(best_tuned_model, model_pkl_path)
    print(f"Saved tuned model PKL to: {model_pkl_path}")


if __name__ == "__main__":
    main()
