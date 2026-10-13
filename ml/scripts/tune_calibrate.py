"""
Tune, calibrate and set decision thresholds (Task 3)
====================================================
Chosen in Task 2:  diabetes = XGBoost + class weights,  CVD = Logistic Regression + class_weight="balanced".

Everything here uses the clean TRAIN split only:
  A. tune hyperparameters (scoring = PR-AUC / average_precision)
  B. get out-of-fold (OOF) raw probabilities, fit a separate calibrator on them
  C. choose two cut-points (t_screen, t_high) from the calibrated OOF probabilities

The held-out data is never loaded. Run from the repo root:
    python ml/scripts/tune_calibrate.py [--dataset diabetes|cvd|all]
"""

import argparse
import json
import os
import time
import warnings

import joblib
import numpy as np
import pandas as pd
import sklearn
import xgboost
import imblearn
from scipy.stats import loguniform, randint, uniform
from sklearn.exceptions import ConvergenceWarning
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss
from sklearn.model_selection import (GridSearchCV, RandomizedSearchCV, RepeatedStratifiedKFold,
                                     StratifiedKFold, cross_val_predict)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

RANDOM_STATE = 42
RECALL_TARGET = {"diabetes": 0.80, "cvd": 0.70}
PRECISION_TARGET = {"diabetes": 0.50, "cvd": 0.35}
MAX_SEARCH_MINUTES = 40
N_ITER = 30
LR_MAX_ITER_START = 5000

SPLITS_DIR = os.path.join("ml", "data", "splits")
RESULTS_DIR = os.path.join("ml", "scripts", "results")
MODELS_DIR = os.path.join(RESULTS_DIR, "final_models")

# Task 2 default settings of the chosen candidates (used when tuning does not help).
XGB_DEFAULTS = dict(n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8, colsample_bytree=0.8)


# ---------------------------------------------------------------- pipelines
def xgb_pipeline(y, **params):
    # scale_pos_weight is only the label ratio n_neg/n_pos (labels, not features).
    spw = float((y == 0).sum() / (y == 1).sum())
    model = XGBClassifier(scale_pos_weight=spw, eval_metric="logloss", n_jobs=-1,
                          random_state=RANDOM_STATE, **params)
    return Pipeline([("scaler", StandardScaler()), ("model", model)])


def lr_pipeline(C=1.0, max_iter=LR_MAX_ITER_START):
    model = LogisticRegression(C=C, class_weight="balanced", penalty="l2", solver="lbfgs",
                               max_iter=max_iter, random_state=RANDOM_STATE)
    return Pipeline([("scaler", StandardScaler()), ("model", model)])


def py(v):
    """Make numpy scalars JSON friendly."""
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    return v


# ---------------------------------------------------------------- A. tuning
def tune_diabetes(X, y, baseline):
    # Time one fit of a mid-size config to project the search runtime.
    probe = xgb_pipeline(y, n_estimators=500, max_depth=5, learning_rate=0.1)
    idx = np.random.RandomState(RANDOM_STATE).permutation(len(y))[: int(0.8 * len(y))]
    t0 = time.time()
    probe.fit(X.iloc[idx], y[idx])
    fit_s = time.time() - t0
    n_iter = N_ITER
    projected = fit_s * 5 * n_iter / 60
    if projected > MAX_SEARCH_MINUTES:
        n_iter = max(8, int(MAX_SEARCH_MINUTES * 60 / (fit_s * 5)))
    print(f"  probe fit {fit_s:.1f}s; projected {projected:.1f} min for n_iter={N_ITER}; using n_iter={n_iter}")

    dist = {
        "model__max_depth": randint(3, 9),
        "model__learning_rate": loguniform(0.02, 0.2),
        "model__n_estimators": randint(200, 801),
        "model__min_child_weight": randint(1, 11),
        "model__subsample": uniform(0.6, 0.4),
        "model__colsample_bytree": uniform(0.6, 0.4),
        "model__reg_lambda": uniform(0.5, 9.5),
        "model__gamma": uniform(0, 2),
    }
    cv = StratifiedKFold(5, shuffle=True, random_state=RANDOM_STATE)
    search = RandomizedSearchCV(xgb_pipeline(y), dist, n_iter=n_iter, scoring="average_precision", cv=cv,
                                random_state=RANDOM_STATE, n_jobs=1, refit=False, verbose=1)
    search.fit(X, y)
    best = {k.replace("model__", ""): py(v) for k, v in search.best_params_.items()}
    info = {
        "method": "RandomizedSearchCV", "cv": "StratifiedKFold(5, shuffle, rs=42)",
        "n_iter_planned": N_ITER, "n_iter_used": n_iter, "probe_fit_seconds": round(fit_s, 1),
        "projected_minutes_at_planned_n_iter": round(projected, 1),
        "scoring": "average_precision", "best_params": best,
        "best_cv_pr_auc": float(search.best_score_),
        "best_cv_pr_auc_std": float(search.cv_results_["std_test_score"][search.best_index_]),
    }
    return info, best, XGB_DEFAULTS


def tune_cvd(X, y, baseline):
    cv = RepeatedStratifiedKFold(n_splits=5, n_repeats=3, random_state=RANDOM_STATE)  # same folds as Task 2
    grid = {"model__C": np.logspace(-3, 2, 11)}
    max_iter = LR_MAX_ITER_START
    while True:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            search = GridSearchCV(lr_pipeline(max_iter=max_iter), grid, scoring="average_precision", cv=cv,
                                  n_jobs=1, refit=False)
            search.fit(X, y)
        converged = not any(issubclass(w.category, ConvergenceWarning) for w in caught)
        print(f"  LR grid with max_iter={max_iter}: ConvergenceWarning={'no' if converged else 'YES'}")
        if converged or max_iter >= 1_000_000:
            break
        max_iter *= 10
    best_c = float(search.best_params_["model__C"])
    info = {
        "method": "GridSearchCV", "cv": "RepeatedStratifiedKFold(5 x 3, rs=42)", "scoring": "average_precision",
        "grid_C": [float(c) for c in grid["model__C"]], "penalty": "l2", "solver": "lbfgs",
        "max_iter_used": max_iter, "convergence_warning_free": bool(converged),
        "best_params": {"C": best_c}, "best_cv_pr_auc": float(search.best_score_),
        "best_cv_pr_auc_std": float(search.cv_results_["std_test_score"][search.best_index_]),
    }
    return info, {"C": best_c}, {"C": 1.0}, max_iter


# ---------------------------------------------------------------- B. calibration
def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def fit_calibrator(kind, raw, y):
    if kind == "isotonic":
        return IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(raw, y)
    # Platt scaling: (almost) unregularised logistic regression on logit(raw)
    return LogisticRegression(C=1e6, max_iter=1000).fit(logit(raw).reshape(-1, 1), y)


def apply_calibrator(kind, cal, raw):
    if kind == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    return cal.predict_proba(logit(raw).reshape(-1, 1))[:, 1]


def reliability(p, y, bins=10):
    """10 equal-count (quantile) bins: mean predicted vs observed rate."""
    b = pd.qcut(pd.Series(p).rank(method="first"), bins, labels=False)
    rows = []
    for i in range(bins):
        m = (b == i).to_numpy()
        rows.append({"bin": i + 1, "n": int(m.sum()), "mean_predicted": float(p[m].mean()),
                     "observed_rate": float(y[m].mean())})
    ece = sum(r["n"] / len(y) * abs(r["mean_predicted"] - r["observed_rate"]) for r in rows)
    return rows, float(ece)


def calib_metrics(p, y):
    table, ece = reliability(p, y)
    return {"brier": float(brier_score_loss(y, p)), "ece_10_quantile_bins": ece, "reliability_table": table}


def oof_raw(make_pipe, X, y, n_repeats):
    """Out-of-fold raw probabilities (averaged over repeats with different fold seeds)."""
    runs = []
    for r in range(n_repeats):
        cv = StratifiedKFold(5, shuffle=True, random_state=RANDOM_STATE + r)
        runs.append(cross_val_predict(make_pipe(), X, y, cv=cv, method="predict_proba")[:, 1])
    return np.mean(runs, axis=0)


def crossfit_calibrated(kind, raw, y):
    """Honest calibrated probs: each OOF point is calibrated by a calibrator that never saw it."""
    out = np.zeros_like(raw)
    for tr, va in StratifiedKFold(5, shuffle=True, random_state=RANDOM_STATE).split(raw.reshape(-1, 1), y):
        out[va] = apply_calibrator(kind, fit_calibrator(kind, raw[tr], y[tr]), raw[va])
    return out


# ---------------------------------------------------------------- C. thresholds
def pr_table(p, y):
    rows = []
    P = y.sum()
    for t in np.round(np.arange(0, 1.0001, 0.01), 2):
        pred = p >= t
        tp = int((pred & (y == 1)).sum())
        prec = tp / pred.sum() if pred.sum() else float("nan")
        rec = tp / P
        f1 = 2 * prec * rec / (prec + rec) if pred.sum() and (prec + rec) > 0 else 0.0
        rows.append({"threshold": float(t), "precision": None if np.isnan(prec) else float(prec),
                     "recall": float(rec), "f1": float(f1), "share_flagged": float(pred.mean())})
    return rows


def choose_thresholds(table, recall_target, precision_target):
    notes = []
    ok_rec = [r for r in table if r["recall"] >= recall_target]
    t_screen = max(r["threshold"] for r in ok_rec)
    ok_prec = [r for r in table if r["precision"] is not None and r["precision"] >= precision_target
               and r["threshold"] > t_screen]
    if ok_prec:
        t_high, fallback = min(r["threshold"] for r in ok_prec), False
    else:
        fallback = True
        cand = [r for r in table if r["threshold"] > t_screen and r["precision"] is not None]
        t_high = max(cand, key=lambda r: r["f1"])["threshold"]
        notes.append(f"PRECISION TARGET {precision_target} NOT REACHABLE above t_screen={t_screen}; "
                     f"t_high is the F1-maximising threshold above t_screen ({t_high}).")
    return t_screen, t_high, fallback, notes


def at(table, t):
    r = next(r for r in table if abs(r["threshold"] - t) < 1e-9)
    return {k: r[k] for k in ("precision", "recall", "f1", "share_flagged")}


def band_stats(p, y, t_screen, t_high):
    masks = {"Low": p < t_screen, "Medium": (p >= t_screen) & (p < t_high), "High": p >= t_high}
    return {k: {"share": float(m.mean()), "n": int(m.sum()),
                "observed_event_rate": float(y[m].mean()) if m.any() else None} for k, m in masks.items()}


# ---------------------------------------------------------------- main per dataset
def run_dataset(name):
    d = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    # Only training data is read here.
    X, y, feats = d["X_train"], np.asarray(d["y_train"]).astype(int), d["feature_names"]
    with open(os.path.join(RESULTS_DIR, f"model_comparison_{name}.json")) as f:
        cmp = json.load(f)
    base_key = "xgboost__weights" if name == "diabetes" else "logreg__weights"
    baseline = cmp["candidates"][base_key]["pr_auc"]
    print(f"\n=== {name}: X_train {X.shape}, prevalence {y.mean():.4f}; Task 2 baseline PR-AUC {baseline['mean']:.4f} ===")
    t_start = time.time()

    # --- A. tuning
    if name == "diabetes":
        info, best, default = tune_diabetes(X, y, baseline)
        make = lambda params: (lambda: xgb_pipeline(y, **params))
        kind, oof_repeats = "isotonic", 1
        max_iter = None
    else:
        info, best, default, max_iter = tune_cvd(X, y, baseline)
        make = lambda params: (lambda: lr_pipeline(C=params["C"], max_iter=max_iter))
        kind, oof_repeats = "platt", 3
    gain = info["best_cv_pr_auc"] - baseline["mean"]
    helped = bool(gain > baseline["std"])
    chosen = best if helped else default
    info.update({
        "task2_baseline_pr_auc": baseline, "gain_over_baseline": float(gain), "tuning_helped_beyond_std": helped,
        "chosen_params": chosen, "chosen_is": "tuned params" if helped else "Task 2 default (simpler) setting",
        "note": "best_cv_pr_auc is the maximum over the search, so it is slightly optimistic.",
    })
    print(f"  best CV PR-AUC {info['best_cv_pr_auc']:.4f} vs baseline {baseline['mean']:.4f} "
          f"(std {baseline['std']:.4f}); helped={helped}; using {info['chosen_is']}")

    # --- B. calibration
    make_pipe = make(chosen)
    print(f"  OOF raw probabilities ({oof_repeats} repeat(s))...")
    raw = oof_raw(make_pipe, X, y, oof_repeats)
    cal = fit_calibrator(kind, raw, y)
    p_cal = apply_calibrator(kind, cal, raw)
    p_cf = crossfit_calibrated(kind, raw, y)
    calibration = {
        "calibrator": "IsotonicRegression(out_of_bounds='clip')" if kind == "isotonic" else "Platt scaling (LogisticRegression on logit(raw))",
        "oof_pr_auc_raw": float(average_precision_score(y, raw)),
        "raw": calib_metrics(raw, y),
        "calibrated_in_sample": calib_metrics(p_cal, y),
        "calibrated_cross_fitted": calib_metrics(p_cf, y),
        "note": "in_sample = calibrator applied to the OOF data it was fitted on (used for thresholds, matches the deployed calibrator); "
                "cross_fitted = honest estimate where each point is calibrated by a calibrator that did not see it.",
    }

    # --- C. thresholds (from calibrated OOF probabilities)
    table = pr_table(p_cal, y)
    t_screen, t_high, fallback, notes = choose_thresholds(table, RECALL_TARGET[name], PRECISION_TARGET[name])
    thresholds = {
        "recall_target": RECALL_TARGET[name], "precision_target": PRECISION_TARGET[name],
        "t_screen": t_screen, "t_high": t_high, "precision_target_fallback_used": fallback, "notes": notes,
        "at_t_screen": at(table, t_screen), "at_t_high": at(table, t_high),
        "bands": band_stats(p_cal, y, t_screen, t_high),
        "bands_definition": "Low < t_screen <= Medium < t_high <= High (on calibrated probability)",
        "precision_recall_threshold_table": table,
    }
    print(f"  t_screen={t_screen} t_high={t_high} fallback={fallback}")

    # --- final models: one base pipeline on ALL training data + separate calibrator
    print("  fitting final base pipeline on all training data...")
    final_pipe = make_pipe()
    final_pipe.fit(X, y)
    ver = versions()
    meta = {"dataset": name, "feature_names": feats, "chosen_params": chosen, "target": d["target"],
            "calibrator_kind": kind,
            "calibrator_input": "raw positive-class probability" if kind == "isotonic" else "logit(raw probability), clipped to [1e-6, 1-1e-6]",
            "t_screen": t_screen, "t_high": t_high, "recall_target": RECALL_TARGET[name],
            "precision_target": PRECISION_TARGET[name], "versions": ver, "uses_test_data": False}
    os.makedirs(MODELS_DIR, exist_ok=True)
    joblib.dump({"model": final_pipe, "metadata": meta}, os.path.join(MODELS_DIR, f"{name}_base_pipeline.pkl"))
    joblib.dump({"model": cal, "metadata": meta}, os.path.join(MODELS_DIR, f"{name}_calibrator.pkl"))

    result = {"dataset": name, "uses_test_data": False, "random_state": RANDOM_STATE,
              "n_train_rows": int(len(y)), "train_prevalence": float(y.mean()), "feature_names": feats,
              "versions": ver, "tuning": info, "calibration": calibration, "thresholds": thresholds,
              "runtime_minutes": round((time.time() - t_start) / 60, 1)}
    assert_finite(result)
    with open(os.path.join(RESULTS_DIR, f"tuning_{name}.json"), "w") as f:
        json.dump(result, f, indent=2)
    print(f"  saved tuning_{name}.json, final models ({result['runtime_minutes']} min)")


def assert_finite(obj):
    if isinstance(obj, dict):
        for v in obj.values():
            assert_finite(v)
    elif isinstance(obj, list):
        for v in obj:
            assert_finite(v)
    elif isinstance(obj, float):
        assert np.isfinite(obj), "NaN/inf in results"


def versions():
    return {"scikit-learn": sklearn.__version__, "imbalanced-learn": imblearn.__version__,
            "xgboost": xgboost.__version__, "numpy": np.__version__}


# ---------------------------------------------------------------- summary
def pct(x):
    return f"{100 * x:.1f}%"


def write_summary():
    L = ["# Tuning, calibration and thresholds: summary", "",
         "Everything below uses the training data only (cross-validation and out-of-fold predictions). "
         "No test-set results are reported here.", ""]
    for name, label, model in (("diabetes", "Diabetes", "XGBoost with class weights"),
                               ("cvd", "CVD (10-year heart disease)", "Logistic Regression with balanced class weights")):
        p = os.path.join(RESULTS_DIR, f"tuning_{name}.json")
        if not os.path.exists(p):
            continue
        with open(p) as f:
            r = json.load(f)
        t, c, th = r["tuning"], r["calibration"], r["thresholds"]
        b = th["bands"]
        L += [f"## {label}", "", f"Model: {model}. Training rows: {r['n_train_rows']}, disease rate {pct(r['train_prevalence'])}.", "",
              "### 1. Tuning", "",
              f"We searched settings with {t['method']} and scored them by PR-AUC (how well the model ranks sick people above healthy ones, "
              "which is more informative than accuracy when the disease is rare).", "",
              "| | PR-AUC (CV) |", "|---|---|",
              f"| Before (Task 2 default) | {t['task2_baseline_pr_auc']['mean']:.3f} +/- {t['task2_baseline_pr_auc']['std']:.3f} |",
              f"| Best found by the search | {t['best_cv_pr_auc']:.3f} |", "",
              f"Gain: {t['gain_over_baseline']:+.3f}. " + ("The gain is bigger than the normal fold-to-fold variation, so we use the tuned settings."
                                                         if t["tuning_helped_beyond_std"] else
                                                         "That is NOT bigger than the fold-to-fold variation, so tuning did not clearly help and we kept the simpler Task 2 default setting."),
              f"Settings used: `{t['chosen_params']}`.", ""]
        if name == "diabetes":
            L += [f"Search size: {t['n_iter_used']} random settings (planned {t['n_iter_planned']}).", ""]
        else:
            L += [f"Logistic Regression max_iter = {t['max_iter_used']} (no convergence warning: {t['convergence_warning_free']}).", ""]
        raw, ci, cf = c["raw"], c["calibrated_in_sample"], c["calibrated_cross_fitted"]
        L += ["### 2. Calibration", "",
              "A model's raw score is not always a true probability (the class weights push scores upwards). "
              f"We fixed this with a separate calibrator ({c['calibrator']}) fitted on out-of-fold predictions. "
              "Lower is better for both numbers (Brier = squared error of the probabilities, ECE = average gap between predicted and observed rate).", "",
              "| | Brier | ECE |", "|---|---|---|",
              f"| Raw | {raw['brier']:.4f} | {raw['ece_10_quantile_bins']:.4f} |",
              f"| Calibrated (cross-fitted, honest) | {cf['brier']:.4f} | {cf['ece_10_quantile_bins']:.4f} |",
              f"| Calibrated (in-sample, used for thresholds) | {ci['brier']:.4f} | {ci['ece_10_quantile_bins']:.4f} |", ""]
        L += ["### 3. Risk bands", "",
              f"Two cut-points on the calibrated probability: **Low** below {th['t_screen']:.2f}, **Medium** from {th['t_screen']:.2f} to {th['t_high']:.2f}, "
              f"**High** from {th['t_high']:.2f} up.", "",
              f"- `t_screen` = {th['t_screen']:.2f}: the highest cut-off that still catches at least {pct(th['recall_target'])} of true cases "
              f"(measured: recall {pct(th['at_t_screen']['recall'])}, precision {pct(th['at_t_screen']['precision'])}). "
              f"In a field setting this flags **{pct(th['at_t_screen']['share_flagged'])}** of screened adults (Medium + High) to catch about {pct(th['at_t_screen']['recall'])} of cases.",
              f"- `t_high` = {th['t_high']:.2f}: about {pct(th['at_t_high']['precision'])} of people at or above it truly have the condition "
              f"(precision target {pct(th['precision_target'])}; recall at this cut-off {pct(th['at_t_high']['recall'])}); "
              f"these are {pct(b['High']['share'])} of people, to prioritise for follow-up.", "",
              "| Band | Share of people | Observed disease rate |", "|---|---|---|"]
        for k in ("Low", "Medium", "High"):
            rate = b[k]["observed_event_rate"]
            L.append(f"| {k} | {pct(b[k]['share'])} | {'n/a' if rate is None else pct(rate)} |")
        L.append("")
        if th["precision_target_fallback_used"]:
            L += [f"**Fallback used:** {' '.join(th['notes'])}", ""]
        else:
            L += ["Both targets were reachable; no fallback was needed.", ""]
    L += ["## Caveats", "",
          "- Thresholds and calibration come from out-of-fold training predictions, so they are estimates; the real check on unseen data comes later.",
          "- This is a screening aid, not a diagnosis. A Low band does not mean zero risk (see the observed rate in the Low band).",
          "- The CVD data had missing values filled with training medians before this work started (see docs/ml_data_lineage.md)."]
    with open(os.path.join(RESULTS_DIR, "tuning_summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", choices=["diabetes", "cvd", "all"], default="all")
    args = ap.parse_args()
    t0 = time.time()
    for name in (["cvd", "diabetes"] if args.dataset == "all" else [args.dataset]):
        run_dataset(name)
    write_summary()
    print(f"\nTotal runtime: {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
