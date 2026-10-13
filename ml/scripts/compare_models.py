"""
Leak-free model comparison (Task 2)
===================================
Compares 3 models x 2 imbalance strategies per dataset with repeated stratified
cross-validation on the clean TRAIN split only. Resampling (SMOTE) lives inside
an imblearn Pipeline, so it only ever sees the training part of each fold.

The test sets are never loaded. No tuning, no final model choice.

Run from the repo root:
    python ml/scripts/compare_models.py [--dataset diabetes|cvd|all]
"""

import argparse
import json
import os
import time

import joblib
import numpy as np
import sklearn
import xgboost
import imblearn
from imblearn.over_sampling import SMOTE
from imblearn.pipeline import Pipeline
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import RepeatedStratifiedKFold
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

RANDOM_STATE = 42
N_SPLITS = 5
N_REPEATS = 3
MAX_DIABETES_MINUTES = 45
MODELS = ["logreg", "random_forest", "xgboost"]
STRATEGIES = ["weights", "smote"]
LEAKY_NAME = "LEAKY_REFERENCE_rf_smote_before_cv"
METRICS = ["roc_auc", "pr_auc", "precision", "recall", "f1"]

SPLITS_DIR = os.path.join("ml", "data", "splits")
RESULTS_DIR = os.path.join("ml", "scripts", "results")


def build_pipeline(model_name, strategy, y_train):
    """StandardScaler -> (SMOTE if strategy == 'smote') -> model."""
    weights = strategy == "weights"
    if model_name == "logreg":
        model = LogisticRegression(max_iter=2000, random_state=RANDOM_STATE,
                                   class_weight="balanced" if weights else None)
    elif model_name == "random_forest":
        model = RandomForestClassifier(n_estimators=300, min_samples_leaf=5, n_jobs=-1,
                                       random_state=RANDOM_STATE,
                                       class_weight="balanced_subsample" if weights else None)
    elif model_name == "xgboost":
        # scale_pos_weight is just the label ratio n_neg/n_pos of y_train (labels only, no features).
        y = np.asarray(y_train)
        spw = float((y == 0).sum() / (y == 1).sum()) if weights else 1.0
        model = XGBClassifier(n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8,
                              colsample_bytree=0.8, eval_metric="logloss", n_jobs=-1,
                              random_state=RANDOM_STATE, scale_pos_weight=spw)
    else:
        raise ValueError(model_name)
    steps = [("scaler", StandardScaler())]
    if strategy == "smote":
        steps.append(("smote", SMOTE(random_state=RANDOM_STATE)))
    elif strategy != "weights":
        raise ValueError(strategy)
    steps.append(("model", model))
    return Pipeline(steps)


def make_splits(X, y, n_repeats):
    cv = RepeatedStratifiedKFold(n_splits=N_SPLITS, n_repeats=n_repeats, random_state=RANDOM_STATE)
    return list(cv.split(X, y))


def run_fold(pipe, X, y, tr, va):
    """Fit on the training part of the fold, score on the untouched validation part."""
    pipe.fit(X.iloc[tr], y[tr])
    prob = pipe.predict_proba(X.iloc[va])[:, 1]
    pred = (prob >= 0.5).astype(int)
    yv = y[va]
    return {
        "roc_auc": roc_auc_score(yv, prob),
        "pr_auc": average_precision_score(yv, prob),
        "precision": precision_score(yv, pred, zero_division=0),
        "recall": recall_score(yv, pred, zero_division=0),
        "f1": f1_score(yv, pred, zero_division=0),
    }


def evaluate(name, make_pipe, X, y, splits):
    t0 = time.time()
    folds = []
    for i, (tr, va) in enumerate(splits, 1):
        folds.append(run_fold(make_pipe(), X, y, tr, va))
        print(f"    {name}: fold {i}/{len(splits)} done ({time.time() - t0:.0f}s)", flush=True)
    out = {"n_folds": len(folds), "seconds": round(time.time() - t0, 1)}
    for m in METRICS:
        vals = np.array([f[m] for f in folds])
        if not np.isfinite(vals).all():
            raise RuntimeError(f"NaN/inf metric {m} for {name}")
        out[m] = {"mean": float(vals.mean()), "std": float(vals.std(ddof=1))}
    return out


def versions():
    return {"scikit-learn": sklearn.__version__, "imbalanced-learn": imblearn.__version__,
            "xgboost": xgboost.__version__, "numpy": np.__version__}


def pick_repeats(name, X, y):
    """Time one fold of the slowest candidates; reduce repeats for diabetes if too slow."""
    if name != "diabetes":
        return N_REPEATS, None
    tr, va = make_splits(X, y, 1)[0]
    worst = 0.0
    for model_name in ("random_forest", "xgboost"):
        t0 = time.time()
        run_fold(build_pipeline(model_name, "smote", y), X, y, tr, va)
        worst = max(worst, time.time() - t0)
    # 6 candidates + leaky reference = 7 sets; the slowest fold time is an upper bound for each fold.
    projected = lambda r: worst * N_SPLITS * r * 7 / 60
    r = N_REPEATS if projected(N_REPEATS) <= MAX_DIABETES_MINUTES else 2
    print(f"  slowest single fold {worst:.0f}s; projected {projected(N_REPEATS):.0f} min at 3 repeats -> using {r}")
    return r, {"slowest_fold_seconds": round(worst, 1), "projected_minutes_3_repeats": round(projected(N_REPEATS), 1)}


def run_dataset(name):
    d = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    # Only train data is read. The held-out part of the split file is never used.
    X, y, feats = d["X_train"], np.asarray(d["y_train"]).astype(int), d["feature_names"]
    print(f"\n=== {name}: X_train {X.shape}, prevalence {y.mean():.4f} ===")
    n_repeats, timing = pick_repeats(name, X, y)
    splits = make_splits(X, y, n_repeats)

    json_path = os.path.join(RESULTS_DIR, f"model_comparison_{name}.json")
    result = {
        "dataset": name, "target": d["target"], "feature_names": feats,
        "n_train_rows": int(len(y)), "train_prevalence": float(y.mean()),
        "versions": versions(),
        "cv": {"scheme": "RepeatedStratifiedKFold", "n_splits": N_SPLITS, "n_repeats": N_REPEATS,
               "n_repeats_used": n_repeats, "random_state": RANDOM_STATE,
               "threshold": 0.5, "data": "clean train split only"},
        "timing_probe": timing,
        "candidates": {},
    }

    def save():
        os.makedirs(RESULTS_DIR, exist_ok=True)
        with open(json_path, "w") as f:
            json.dump(result, f, indent=2)

    for model_name in MODELS:
        for strategy in STRATEGIES:
            cname = f"{model_name}__{strategy}"
            print(f"  candidate {cname}", flush=True)
            result["candidates"][cname] = evaluate(
                cname, lambda: build_pipeline(model_name, strategy, y), X, y, splits)
            save()

    # Leaky reference: the OLD flawed method. SMOTE on the whole train set first,
    # then the same CV. Synthetic neighbours leak across folds. NOT a candidate.
    print(f"  {LEAKY_NAME}", flush=True)
    Xs, ys = SMOTE(random_state=RANDOM_STATE).fit_resample(X, y)
    leaky_pipe = lambda: Pipeline([("scaler", StandardScaler()),
                                   ("model", RandomForestClassifier(n_estimators=300, min_samples_leaf=5,
                                                                    n_jobs=-1, random_state=RANDOM_STATE))])
    result[LEAKY_NAME] = evaluate(LEAKY_NAME, leaky_pipe, Xs, ys, make_splits(Xs, ys, n_repeats))
    result[LEAKY_NAME]["note"] = "Flawed on purpose: resampled before CV. Not a candidate."
    save()
    print(f"  saved {json_path}")


def fmt(m):
    return f"{m['mean']:.3f} +/- {m['std']:.3f}"


def write_summary():
    cols = ["pr_auc", "roc_auc", "precision", "recall", "f1"]
    header = ["| Candidate | PR-AUC | ROC-AUC | Precision | Recall | F1 |", "|---|---|---|---|---|---|"]
    lines = ["# Model comparison summary (leak-free CV)", "",
             "Repeated stratified 5-fold CV on the clean train split only; scaling and SMOTE are fitted inside each fold.",
             "Threshold 0.5 for precision/recall/F1. Test sets were not used. This file makes no model recommendation.", ""]
    for name in ("diabetes", "cvd"):
        p = os.path.join(RESULTS_DIR, f"model_comparison_{name}.json")
        if not os.path.exists(p):
            continue
        with open(p) as f:
            r = json.load(f)
        cands = sorted(r["candidates"].items(), key=lambda kv: -kv[1]["pr_auc"]["mean"])
        v = r["versions"]
        lines += [f"## {name}", "",
                  f"Train rows: {r['n_train_rows']}, prevalence {r['train_prevalence']:.4f}, "
                  f"folds: {r['cv']['n_splits']} x {r['cv']['n_repeats_used']} repeats, "
                  f"scikit-learn {v['scikit-learn']}, imbalanced-learn {v['imbalanced-learn']}, xgboost {v['xgboost']}.", ""]
        lines += header
        for cname, c in cands:
            lines.append(f"| {cname} | " + " | ".join(fmt(c[m]) for m in cols) + " |")
        (n1, c1), (n2, c2) = cands[0], cands[1]
        tie = c1["pr_auc"]["mean"] - c2["pr_auc"]["mean"] <= max(c1["pr_auc"]["std"], c2["pr_auc"]["std"])
        lines += ["", f"Top 2 by PR-AUC: **{n1}**, **{n2}**.",
                  "Statistical tie: the top two are within one std of each other on PR-AUC." if tie
                  else "The top two are separated by more than one std on PR-AUC.", "",
                  "Leaky reference (flawed method, not a candidate):", ""]
        lines += header
        lines += [f"| {LEAKY_NAME} | " + " | ".join(fmt(r[LEAKY_NAME][m]) for m in cols) + " |", ""]
    with open(os.path.join(RESULTS_DIR, "model_comparison_summary.md"), "w") as f:
        f.write("\n".join(lines))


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
