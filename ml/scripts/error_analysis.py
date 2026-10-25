"""
Error analysis of the two FROZEN final models (Task 4b)
=======================================================
PRIMARY analysis: out-of-fold (OOF) predictions on the TRAINING data only. In each fold an unfitted
clone of the frozen base pipeline is fitted on the training folds, scores the held-out fold, and the
FROZEN calibrator is applied. Thresholds are the frozen t_screen / t_high.

The held-out test split is read ONLY inside test_confirmation(), which gives descriptive tables.
Nothing here changes a model, calibrator, threshold or earlier result: findings are limitations.

Run from the repo root:
    python ml/scripts/error_analysis.py
"""

import json
import os
import sys
import time

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.base import clone
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import StratifiedKFold

RANDOM_STATE = 42
N_BOOT = 1000
N_DRAWS = 20
MIN_GROUP = 30          # min positives and negatives to judge a subgroup
SANITY_TOL = 0.02
NAMES = ["diabetes", "cvd"]

SPLITS_DIR = os.path.join("ml", "data", "splits")
RESULTS_DIR = os.path.join("ml", "scripts", "results")
MODELS_DIR = os.path.join(RESULTS_DIR, "final_models")
FIG_DIR = os.path.join(RESULTS_DIR, "figures")

# Clinical validation ranges, copied from backend/app/schemas/features.py (read-only reference).
CLIP = {"bmi": (10.0, 75.0), "BMI": (10.0, 75.0), "blood_glucose_level": (40.0, 600.0), "glucose": (40.0, 600.0),
        "sysBP": (50.0, 260.0), "diaBP": (30.0, 180.0), "heartRate": (30.0, 240.0)}
SCENARIOS = {
    "diabetes": {"control": {}, "typical": {"bmi": 0.5, "blood_glucose_level": 10.0},
                 "poor": {"bmi": 1.5, "blood_glucose_level": 30.0}},
    "cvd": {"control": {}, "typical": {"sysBP": 4, "diaBP": 3, "BMI": 0.5, "heartRate": 3, "glucose": 10},
            "poor": {"sysBP": 10, "diaBP": 7, "BMI": 1.5, "heartRate": 8, "glucose": 30}},
}


# ---------------------------------------------------------------- generic helpers
def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def calibrate(meta, cal, raw):
    """Apply the frozen calibrator with the input convention stored in its metadata."""
    if meta["calibrator_kind"] == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    return cal.predict_proba(logit(raw).reshape(-1, 1))[:, 1]


def nz(v):
    """NaN -> None so JSON stays valid; also converts numpy scalars."""
    if v is None:
        return None
    v = float(v)
    return None if np.isnan(v) else v


def clean(obj):
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        return nz(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    return obj


def ci_dict(samples, est):
    samples = np.asarray(samples, dtype=float)
    samples = samples[~np.isnan(samples)]
    if len(samples) < 20 or est is None or np.isnan(est):
        return {"estimate": nz(est), "ci_low": None, "ci_high": None}
    lo, hi = np.percentile(samples, [2.5, 97.5])
    return {"estimate": float(est), "ci_low": float(lo), "ci_high": float(hi)}


def band_idx(p, ts, th):
    """0 = Low (< t_screen), 1 = Medium, 2 = High (>= t_high)."""
    return (p >= ts).astype(int) + (p >= th).astype(int)


def rec_prec(p, y, t):
    pred = p >= t
    tp = int((pred & (y == 1)).sum())
    pos, flagged = int((y == 1).sum()), int(pred.sum())
    return (tp / pos if pos else np.nan), (tp / flagged if flagged else np.nan), (flagged / len(y) if len(y) else np.nan)


# ---------------------------------------------------------------- loading
def load_frozen(name):
    base = joblib.load(os.path.join(MODELS_DIR, f"{name}_base_pipeline.pkl"))
    cal = joblib.load(os.path.join(MODELS_DIR, f"{name}_calibrator.pkl"))
    with open(os.path.join(RESULTS_DIR, f"tuning_{name}.json")) as f:
        tuning = json.load(f)
    meta = base["metadata"]
    assert (meta["t_screen"], meta["t_high"]) == (tuning["thresholds"]["t_screen"], tuning["thresholds"]["t_high"])
    return base["model"], cal["model"], meta, tuning


def load_train(name, meta):
    split = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    return split["X_train"][meta["feature_names"]].reset_index(drop=True), np.asarray(split["y_train"]).astype(int)


# ---------------------------------------------------------------- A. OOF predictions
def oof_predictions(frozen_model, X, y, meta, cal):
    cv = StratifiedKFold(5, shuffle=True, random_state=RANDOM_STATE)
    folds, models = [], []
    p = np.zeros(len(y))
    raw = np.zeros(len(y))
    for tr, va in cv.split(X, y):
        m = clone(frozen_model)  # unfitted copy with the frozen hyperparameters
        m.fit(X.iloc[tr], y[tr])
        raw[va] = m.predict_proba(X.iloc[va])[:, 1]
        p[va] = calibrate(meta, cal, raw[va])
        folds.append((tr, va))
        models.append(m)
    return p, raw, folds, models


def score_oof(X, folds, models, meta, cal, transform=None):
    """Re-score every held-out fold with its own fold model, optionally after changing the held-out rows."""
    p = np.zeros(len(X))
    for (tr, va), m in zip(folds, models):
        Xv = X.iloc[va].copy()
        if transform is not None:
            Xv = transform(Xv)
        p[va] = calibrate(meta, cal, m.predict_proba(Xv)[:, 1])
    return p


# ---------------------------------------------------------------- B1. error summary and profiles
def error_summary(p, y, t):
    pred = p >= t
    tp = int((pred & (y == 1)).sum()); fp = int((pred & (y == 0)).sum())
    fn = int((~pred & (y == 1)).sum()); tn = int((~pred & (y == 0)).sum())
    return {"threshold": t, "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "false_negative_rate": fn / (fn + tp) if fn + tp else None,
            "false_positive_rate": fp / (fp + tn) if fp + tn else None}


def profile(X, mask_a, mask_b):
    """Per-feature mean/median of group a vs b and standardized mean difference (a minus b)."""
    rows = {}
    for c in X.columns:
        a, b = X.loc[mask_a, c].astype(float), X.loc[mask_b, c].astype(float)
        sd = np.sqrt((a.var(ddof=1) + b.var(ddof=1)) / 2) if len(a) > 1 and len(b) > 1 else np.nan
        smd = (a.mean() - b.mean()) / sd if sd and not np.isnan(sd) and sd > 0 else 0.0
        rows[c] = {"mean_a": a.mean(), "median_a": a.median(), "mean_b": b.mean(), "median_b": b.median(), "smd": smd}
    top = sorted(rows, key=lambda c: -abs(rows[c]["smd"]))[:5]
    return {"n_a": int(mask_a.sum()), "n_b": int(mask_b.sum()), "features": rows,
            "top5": [{"feature": c, **rows[c]} for c in top]}


def error_block(X, y, p, ts, th):
    out = {"at_t_screen": error_summary(p, y, ts), "at_t_high": error_summary(p, y, th)}
    for lab, t in (("t_screen", ts), ("t_high", th)):
        pred = p >= t
        out[f"fn_vs_tp_at_{lab}"] = profile(X, (~pred) & (y == 1), pred & (y == 1))
        out[f"fp_vs_tn_at_{lab}"] = profile(X, pred & (y == 0), (~pred) & (y == 0))
    fn = (p < ts) & (y == 1)
    n_fn = int(fn.sum())
    out["false_negative_miss_types_at_t_screen"] = {
        "n_false_negatives": n_fn,
        "near_miss_share (p >= 0.5*t_screen)": float((p[fn] >= 0.5 * ts).mean()) if n_fn else None,
        "confident_miss_share (p < 0.25*t_screen)": float((p[fn] < 0.25 * ts).mean()) if n_fn else None,
        "in_between_share": float(((p[fn] >= 0.25 * ts) & (p[fn] < 0.5 * ts)).mean()) if n_fn else None}
    return out


# ---------------------------------------------------------------- B2. subgroups
def partitions(name, X):
    """Each partition is a list of (label, mask); masks of one partition cover every row exactly once."""
    def cuts(col, edges, labels):
        v = X[col].to_numpy(dtype=float)
        idx = np.digitize(v, edges)
        return [(l, idx == i) for i, l in enumerate(labels)]

    def levels(col):
        return [(f"{col}={v}", (X[col] == v).to_numpy()) for v in sorted(X[col].unique())]

    def onehot(prefix):
        return [(c, (X[c] == 1).to_numpy()) for c in X.columns if c.startswith(prefix)]

    if name == "diabetes":
        return {"age_band": cuts("age", [40, 60], ["18-39", "40-59", "60+"]),
                "gender": onehot("gender_"),
                "bmi_band": cuts("bmi", [18.5, 25, 30], ["<18.5", "18.5-25", "25-30", "30+"]),
                "smoking_history": onehot("smoking_history_"),
                "hypertension": levels("hypertension"), "heart_disease": levels("heart_disease")}
    return {"age_band": cuts("age", [45, 55], ["<45", "45-54", "55+"]),
            "sex": levels("sex"), "currentSmoker": levels("currentSmoker"),
            "prevalentHyp": levels("prevalentHyp"), "BPMeds": levels("BPMeds"),
            "bmi_band": cuts("BMI", [18.5, 25, 30], ["<18.5", "18.5-25", "25-30", "30+"]),
            "diabetes": levels("diabetes")}


def subgroup_row(p, y, mask, ts, th, overall_recall, rs):
    ps, ys = p[mask], y[mask]
    n, pos = int(mask.sum()), int((ys == 1).sum())
    neg = n - pos
    row = {"n": n, "positives": pos}
    if n == 0:
        return {**row, "flags": ["too small"], "note": "empty subgroup"}
    row.update({"prevalence": pos / n, "mean_predicted": float(ps.mean()), "observed_rate": float(ys.mean()),
                "calibration_gap": float(ps.mean() - ys.mean())})
    for lab, t in (("t_screen", ts), ("t_high", th)):
        r, pr, fl = rec_prec(ps, ys, t)
        row[f"at_{lab}"] = {"recall": nz(r), "precision": nz(pr), "flagged_share": nz(fl)}
    row["roc_auc"] = float(roc_auc_score(ys, ps)) if pos >= MIN_GROUP and neg >= MIN_GROUP else "insufficient data"
    rec_s, gap_s = [], []
    for _ in range(N_BOOT):
        idx = rs.randint(0, n, n)
        pb, yb = ps[idx], ys[idx]
        pos_b = yb.sum()
        rec_s.append(((pb >= ts) & (yb == 1)).sum() / pos_b if pos_b else np.nan)
        gap_s.append(pb.mean() - yb.mean())
    row["recall_at_t_screen_ci"] = ci_dict(rec_s, row["at_t_screen"]["recall"])
    row["calibration_gap_ci"] = ci_dict(gap_s, row["calibration_gap"])
    flags = []
    if pos < MIN_GROUP or neg < MIN_GROUP:
        flags.append("too small")
    else:
        rc, gc = row["recall_at_t_screen_ci"], row["calibration_gap_ci"]
        if rc["ci_low"] is not None and (rc["ci_high"] < overall_recall or rc["ci_low"] > overall_recall):
            flags.append("recall differs from overall (CI excludes overall recall)")
        if gc["ci_low"] is not None and (gc["ci_low"] > 0 or gc["ci_high"] < 0):
            flags.append("miscalibrated (gap CI excludes 0)")
    row["flags"] = flags
    return row


def subgroup_table(name, X, y, p, ts, th):
    rs = np.random.RandomState(RANDOM_STATE)
    overall_recall = rec_prec(p, y, ts)[0]
    out = {}
    for part, groups in partitions(name, X).items():
        assert sum(int(m.sum()) for _, m in groups) == len(y), f"partition {part} does not cover all rows"
        out[part] = {label: subgroup_row(p, y, m, ts, th, overall_recall, rs) for label, m in groups}
    return {"note": "Exploratory; not corrected for multiple comparisons.", "overall_recall_at_t_screen": overall_recall,
            "partitions": out}


def flagged_labels(table):
    return sorted(f"{part}: {label}" for part, groups in table["partitions"].items()
                  for label, r in groups.items() if r["flags"] and r["flags"] != ["too small"])


# ---------------------------------------------------------------- B3. measurement-noise robustness
def noise_transform(sds, rs):
    def f(Xv):
        for col, sd in sds.items():
            lo, hi = CLIP[col]
            Xv[col] = np.clip(Xv[col].to_numpy(dtype=float) + (rs.normal(0, sd, len(Xv)) if sd else 0.0), lo, hi)
        return Xv
    return f


def robustness(name, X, y, base_p, folds, models, meta, cal, ts, th):
    base_band = band_idx(base_p, ts, th)
    base_rec = rec_prec(base_p, y, ts)[0]
    base_roc, base_pr = roc_auc_score(y, base_p), average_precision_score(y, base_p)
    out = {}
    rule_clean = None
    if name == "cvd":
        rule_clean = ((X["sysBP"] >= 140) | (X["diaBP"] >= 90)).to_numpy()
    for si, (scen, sds) in enumerate(SCENARIOS[name].items()):
        draws = 1 if not sds else N_DRAWS
        recs = []
        for d in range(draws):
            rs = np.random.RandomState(RANDOM_STATE + 1000 * si + d)
            p = score_oof(X, folds, models, meta, cal, noise_transform(sds, rs))
            b = band_idx(p, ts, th)
            rec = {"band_change": float((b != base_band).mean()),
                   "high_in_or_out": float(((b == 2) != (base_band == 2)).mean()),
                   "recall_change_at_t_screen": rec_prec(p, y, ts)[0] - base_rec,
                   "roc_auc_change": roc_auc_score(y, p) - base_roc,
                   "pr_auc_change": average_precision_score(y, p) - base_pr}
            if name == "cvd":
                # noise applied to the same held-out rows again (same stream) to measure the rule flag
                rs2 = np.random.RandomState(RANDOM_STATE + 1000 * si + d)
                flips = []
                for tr, va in folds:
                    Xv = noise_transform(sds, rs2)(X.iloc[va].copy())
                    flips.append(((Xv["sysBP"] >= 140) | (Xv["diaBP"] >= 90)).to_numpy() != rule_clean[va])
                rec["hypertension_rule_flip_share"] = float(np.concatenate(flips).mean())
            recs.append(rec)
        out[scen] = {"noise_sd": sds, "n_draws": draws,
                     "metrics": {k: {"mean": float(np.mean([r[k] for r in recs])),
                                     "sd": float(np.std([r[k] for r in recs], ddof=1)) if draws > 1 else 0.0}
                                 for k in recs[0]}}
    if name == "cvd":
        near = ((X["sysBP"] - 140).abs() <= 5) | ((X["diaBP"] - 90).abs() <= 5)
        out["share_within_5mmHg_of_140_or_90"] = float(near.mean())
    out["note"] = ("Noise added to held-out rows only; clipped to clinical validation ranges; binary and one-hot columns unchanged "
                   "(CVD prevalentHyp is held fixed here; its rule flag is measured separately).")
    return out


# ---------------------------------------------------------------- B4. train-serve skew
def skew_checks(name, X, y, base_p, folds, models, meta, cal, ts, th):
    if name != "cvd":
        return {"note": "Skew checks 4a/4b apply to the CVD model only."}
    out = {}
    rule = ((X["sysBP"] >= 140) | (X["diaBP"] >= 90)).astype(int)
    ds = X["prevalentHyp"].astype(int)
    ct = pd.crosstab(ds, rule)
    agree = float((ds == rule).mean())
    out["4a_hypertension"] = {
        "dataset_prevalentHyp_vs_rule": {"agreement": agree, "dataset_1_rule_0": int(((ds == 1) & (rule == 0)).sum()),
                                         "dataset_0_rule_1": int(((ds == 0) & (rule == 1)).sum()),
                                         "dataset_prevalence": float(ds.mean()), "rule_prevalence": float(rule.mean()),
                                         "crosstab": {str(k): {str(c): int(v) for c, v in r.items()} for k, r in ct.iterrows()}}}

    def use_rule(Xv):
        Xv["prevalentHyp"] = ((Xv["sysBP"] >= 140) | (Xv["diaBP"] >= 90)).astype(int)
        return Xv
    p2 = score_oof(X, folds, models, meta, cal, use_rule)
    b0, b1 = band_idx(base_p, ts, th), band_idx(p2, ts, th)
    r0, r1 = rec_prec(base_p, y, ts), rec_prec(p2, y, ts)
    h0, h1 = rec_prec(base_p, y, th), rec_prec(p2, y, th)
    out["4a_hypertension"]["rescored_with_rule_flag"] = {
        "share_rows_changing_band": float((b0 != b1).mean()), "mean_probability_change": float((p2 - base_p).mean()),
        "recall_at_t_screen": {"before": r0[0], "after": r1[0]}, "precision_at_t_screen": {"before": r0[1], "after": r1[1]},
        "recall_at_t_high": {"before": h0[0], "after": h1[0]}, "precision_at_t_high": {"before": h0[1], "after": h1[1]}}

    d = X["diabetes"].astype(int).to_numpy()
    res = {}
    for label, frm, to in (("0_to_1", 0, 1), ("1_to_0", 1, 0)):
        def toggle(Xv, to=to):
            Xv["diabetes"] = to
            return Xv
        p3 = score_oof(X, folds, models, meta, cal, toggle)
        m = d == frm
        delta = (p3 - base_p)[m]
        res[label] = {"n_rows_toggled": int(m.sum()), "mean_change": float(delta.mean()), "max_change": float(delta.max()), "min_change": float(delta.min()),
                      "max_abs_change": float(np.abs(delta).max()),
                      "share_changing_band": float((band_idx(p3, ts, th)[m] != band_idx(base_p, ts, th)[m]).mean())}
    out["4b_diabetes_flag_toggle"] = res
    return out


# ---------------------------------------------------------------- B5. borderline
def borderline(p, ts, th):
    return {f"within_{w}_of_{lab}": float((np.abs(p - t) <= w).mean())
            for lab, t in (("t_screen", ts), ("t_high", th)) for w in (0.02, 0.05)}


# ---------------------------------------------------------------- C. test confirmation (the ONLY place the test split is read)
def test_confirmation(name, frozen_final, cal, meta, oof_block, oof_table):
    split = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    Xt = split["X_test"][meta["feature_names"]].reset_index(drop=True)
    yt = np.asarray(split["y_test"]).astype(int)
    ts, th = meta["t_screen"], meta["t_high"]
    p = calibrate(meta, cal, frozen_final.predict_proba(Xt)[:, 1])
    block = error_block(Xt, yt, p, ts, th)
    table = subgroup_table(name, Xt, yt, p, ts, th)
    o, t_ = flagged_labels(oof_table), flagged_labels(table)
    return {
        "uses_test_data": True,
        "note": ("Descriptive confirmation only. The test set had already been used once for the final evaluation (Task 4). "
                 "Nothing was changed because of these results."),
        "n_test": int(len(yt)), "n_test_positives": int(yt.sum()),
        "error_summary": {"at_t_screen": block["at_t_screen"], "at_t_high": block["at_t_high"]},
        "fn_vs_tp_at_t_screen": block["fn_vs_tp_at_t_screen"],
        "false_negative_miss_types_at_t_screen": block["false_negative_miss_types_at_t_screen"],
        "subgroups": table,
        "agreement_with_oof": {
            "fn_rate_at_t_screen": {"oof": oof_block["at_t_screen"]["false_negative_rate"], "test": block["at_t_screen"]["false_negative_rate"]},
            "fp_rate_at_t_screen": {"oof": oof_block["at_t_screen"]["false_positive_rate"], "test": block["at_t_screen"]["false_positive_rate"]},
            "top5_fn_features_oof": [r["feature"] for r in oof_block["fn_vs_tp_at_t_screen"]["top5"]],
            "top5_fn_features_test": [r["feature"] for r in block["fn_vs_tp_at_t_screen"]["top5"]],
            "flagged_subgroups_oof": o, "flagged_subgroups_test": t_, "flagged_in_both": sorted(set(o) & set(t_))},
    }


# ---------------------------------------------------------------- per dataset
def analyse(name):
    t0 = time.time()
    frozen_final, cal, meta, tuning = load_frozen(name)
    X, y = load_train(name, meta)
    ts, th = meta["t_screen"], meta["t_high"]
    print(f"\n=== {name}: train {X.shape}, prevalence {y.mean():.4f}; t_screen={ts} t_high={th} ===", flush=True)

    p, raw, folds, models = oof_predictions(frozen_final, X, y, meta, cal)
    sanity = {"oof_pr_auc_raw": {"this_run": float(average_precision_score(y, raw)), "tuning_json": tuning["calibration"]["oof_pr_auc_raw"]},
              "recall_at_t_screen": {"this_run": rec_prec(p, y, ts)[0], "tuning_json": tuning["thresholds"]["at_t_screen"]["recall"]},
              "tolerance": SANITY_TOL}
    for k in ("oof_pr_auc_raw", "recall_at_t_screen"):
        sanity[k]["abs_diff"] = abs(sanity[k]["this_run"] - sanity[k]["tuning_json"])
    sanity["passed"] = all(sanity[k]["abs_diff"] <= SANITY_TOL for k in ("oof_pr_auc_raw", "recall_at_t_screen"))
    print(f"  sanity: {sanity}")
    if not sanity["passed"]:
        print("STOP: OOF sanity check against tuning JSON failed.")
        sys.exit(4)

    block = error_block(X, y, p, ts, th)
    print("  subgroups...", flush=True)
    table = subgroup_table(name, X, y, p, ts, th)
    print("  noise robustness...", flush=True)
    rob = robustness(name, X, y, p, folds, models, meta, cal, ts, th)
    print("  skew checks...", flush=True)
    skew = skew_checks(name, X, y, p, folds, models, meta, cal, ts, th)
    oof = {"uses_test_data": False, "sanity_check": sanity, "error_analysis": block, "subgroups": table,
           "robustness": rob, "train_serve_skew": skew, "borderline": borderline(p, ts, th)}
    print("  test confirmation (descriptive)...", flush=True)
    tc = test_confirmation(name, frozen_final, cal, meta, block, table)
    res = {"dataset": name, "frozen_thresholds": {"t_screen": ts, "t_high": th},
           "settings": {"random_state": RANDOM_STATE, "oof_folds": 5, "bootstrap_resamples": N_BOOT, "noise_draws": N_DRAWS,
                        "min_group_for_judgement": MIN_GROUP, "noise_clip_ranges": {k: list(v) for k, v in CLIP.items()}},
           "versions": {"scikit-learn": sklearn.__version__, "numpy": np.__version__, "pandas": pd.__version__},
           "oof_analysis": oof, "test_confirmation": tc, "runtime_minutes": round((time.time() - t0) / 60, 1)}
    with open(os.path.join(RESULTS_DIR, f"error_analysis_{name}.json"), "w") as f:
        json.dump(clean(res), f, indent=2)
    return clean(res)


# ---------------------------------------------------------------- figures
def make_figures(res):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return "skipped (matplotlib is not installed)"
    os.makedirs(FIG_DIR, exist_ok=True)
    plt.rcParams.update({"font.size": 12})
    for name, r in res.items():
        tab = r["oof_analysis"]["subgroups"]
        rows = [(f"{part}: {lab}", g) for part, gs in tab["partitions"].items() for lab, g in gs.items() if g["n"] > 0]

        def color(g):
            return "grey" if g["flags"] == ["too small"] else ("tab:orange" if g["flags"] else "tab:blue")

        for fig_name, key, title, xlabel, ref in (
                ("subgroup_recall", "recall_at_t_screen_ci", f"{name}: recall at t_screen by subgroup (OOF, 95% CI)", "Recall at t_screen", tab["overall_recall_at_t_screen"]),
                ("subgroup_calibration_gap", "calibration_gap_ci", f"{name}: calibration gap by subgroup (OOF, 95% CI)", "Mean predicted minus observed rate", 0.0)):
            sel = [(l, g) for l, g in rows if g[key]["estimate"] is not None]
            fig, ax = plt.subplots(figsize=(10, 0.38 * len(sel) + 2))
            for i, (l, g) in enumerate(sel):
                c = g[key]
                lo, hi = c["ci_low"], c["ci_high"]
                xerr = None if lo is None else [[c["estimate"] - lo], [hi - c["estimate"]]]
                ax.errorbar(c["estimate"], i, xerr=xerr, fmt="o", color=color(g), capsize=3)
            ax.axvline(ref, color="red", linestyle="--", label="Overall" if ref else "Zero")
            ax.set_yticks(range(len(sel))); ax.set_yticklabels([l for l, _ in sel]); ax.invert_yaxis()
            ax.set(title=title + "\norange = flagged, grey = too small", xlabel=xlabel); ax.legend()
            fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"error_{name}_{fig_name}.png"), dpi=150); plt.close(fig)

        rob = r["oof_analysis"]["robustness"]
        scens = ["control", "typical", "poor"]
        fig, ax = plt.subplots(figsize=(7, 5))
        m = [rob[s]["metrics"]["band_change"]["mean"] * 100 for s in scens]
        sd = [rob[s]["metrics"]["band_change"]["sd"] * 100 for s in scens]
        ax.bar(scens, m, yerr=sd, capsize=5, color=["grey", "tab:blue", "tab:orange"])
        ax.set(title=f"{name}: rows changing risk band under measurement noise", ylabel="Share of rows changing band (%)", xlabel="Noise scenario")
        fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"error_{name}_noise_band_change.png"), dpi=150); plt.close(fig)

        feats = sorted(r["oof_analysis"]["error_analysis"]["fn_vs_tp_at_t_screen"]["features"].items(), key=lambda kv: -abs(kv[1]["smd"]))[:8]
        fig, ax = plt.subplots(figsize=(8, 5))
        ax.barh([f for f, _ in feats], [v["smd"] for _, v in feats], color="tab:red")
        ax.invert_yaxis(); ax.axvline(0, color="black")
        ax.set(title=f"{name}: missed cases (FN) vs caught cases (TP), top features", xlabel="Standardized mean difference (FN minus TP)")
        fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"error_{name}_fn_vs_tp.png"), dpi=150); plt.close(fig)
    return f"saved to {FIG_DIR}"


# ---------------------------------------------------------------- summary
def pct(x, d=1):
    return "n/a" if x is None else f"{100 * x:.{d}f}%"


def describe(name, r):
    o, tc = r["oof_analysis"], r["test_confirmation"]
    ea, es = o["error_analysis"], o["error_analysis"]["at_t_screen"]
    eh = o["error_analysis"]["at_t_high"]
    L = []
    L.append(f"- **Who is missed.** At the screening cut-off the model misses {es['fn']} of {es['fn'] + es['tp']} true cases "
             f"({pct(es['false_negative_rate'])}) and raises {es['fp']} false alarms ({pct(es['false_positive_rate'])} of healthy people). "
             f"At the High cut-off it misses {pct(eh['false_negative_rate'])} of cases. "
             f"Of the cases missed at the screening cut-off, {pct(ea['false_negative_miss_types_at_t_screen']['near_miss_share (p >= 0.5*t_screen)'])} are near misses "
             f"(probability at least half the cut-off) and {pct(ea['false_negative_miss_types_at_t_screen']['confident_miss_share (p < 0.25*t_screen)'])} are confident misses (below a quarter of it).")
    top = ea["fn_vs_tp_at_t_screen"]["top5"]
    L.append("- **What missed cases look like** (compared with caught cases, standardized difference; negative = lower in missed cases): "
             + "; ".join(f"{t['feature']} {t['smd']:+.2f} (mean {t['mean_a']:.2f} vs {t['mean_b']:.2f})" for t in top) + ".")
    fl = flagged_labels(o["subgroups"])
    n_rec = sum(1 for gs in o["subgroups"]["partitions"].values() for g in gs.values() if any(f.startswith("recall") for f in g["flags"]))
    n_cal = sum(1 for gs in o["subgroups"]["partitions"].values() for g in gs.values() if any(f.startswith("miscal") for f in g["flags"]))
    small = [f"{p}: {l}" for p, gs in o["subgroups"]["partitions"].items() for l, g in gs.items() if g["flags"] == ["too small"]]
    L.append(f"- **Subgroups** (exploratory, not corrected for multiple comparisons; overall OOF recall {pct(o['subgroups']['overall_recall_at_t_screen'])}): "
             f"{n_rec} subgroups have recall clearly different from overall and {n_cal} are miscalibrated (see table below). "
             + (f"Too small to judge: {', '.join(small)}." if small else ""))
    rob = o["robustness"]
    ty, po = rob["typical"]["metrics"], rob["poor"]["metrics"]
    L.append(f"- **Robustness to measurement error.** With typical noise {pct(ty['band_change']['mean'])} of people change risk band "
             f"(recall at t_screen changes by {100 * ty['recall_change_at_t_screen']['mean']:+.1f} points, ROC-AUC {ty['roc_auc_change']['mean']:+.3f}); "
             f"with poor-quality measurements {pct(po['band_change']['mean'])} change band "
             f"(recall {100 * po['recall_change_at_t_screen']['mean']:+.1f} points, ROC-AUC {po['roc_auc_change']['mean']:+.3f}). "
             f"Movement into or out of High: {pct(ty['high_in_or_out']['mean'])} (typical), {pct(po['high_in_or_out']['mean'])} (poor).")
    if name == "cvd":
        sk = o["train_serve_skew"]
        a = sk["4a_hypertension"]["dataset_prevalentHyp_vs_rule"]
        rs_ = sk["4a_hypertension"]["rescored_with_rule_flag"]
        L.append(f"- **Hypertension rule flag.** The dataset's prevalentHyp label and the rule (sysBP >= 140 or diaBP >= 90) agree on {pct(a['agreement'])} of training rows "
                 f"(dataset prevalence {pct(a['dataset_prevalence'])}, rule {pct(a['rule_prevalence'])}). Using the rule as the live app does moves "
                 f"{pct(rs_['share_rows_changing_band'])} of people to another band and changes mean risk by {rs_['mean_probability_change']:+.4f}; "
                 f"recall at t_screen goes {pct(rs_['recall_at_t_screen']['before'])} to {pct(rs_['recall_at_t_screen']['after'])}, precision {pct(rs_['precision_at_t_screen']['before'])} to {pct(rs_['precision_at_t_screen']['after'])}. "
                 f"Measurement noise flips the rule flag for {pct(rob['typical']['metrics']['hypertension_rule_flip_share']['mean'])} (typical) to {pct(rob['poor']['metrics']['hypertension_rule_flip_share']['mean'])} (poor) of people, "
                 f"and {pct(rob['share_within_5mmHg_of_140_or_90'])} of people sit within 5 mmHg of a cut-off.")
        t = sk["4b_diabetes_flag_toggle"]
        L.append(f"- **A wrong diabetes flag feeding the CVD model.** Switching diabetes 0 to 1 raises CVD probability by {t['0_to_1']['mean_change']:+.4f} on average "
                 f"(max {t['0_to_1']['max_change']:+.4f}) and moves {pct(t['0_to_1']['share_changing_band'])} of those people to another band; switching 1 to 0 changes it by {t['1_to_0']['mean_change']:+.4f} on average "
                 f"(largest drop {t['1_to_0']['min_change']:+.4f}), moving {pct(t['1_to_0']['share_changing_band'])} of {t['1_to_0']['n_rows_toggled']} such people.")
    b = o["borderline"]
    L.append(f"- **Borderline cases.** {pct(b['within_0.02_of_t_screen'])} of people are within 0.02 of the screening cut-off ({pct(b['within_0.05_of_t_screen'])} within 0.05) "
             f"and {pct(b['within_0.02_of_t_high'])} within 0.02 of the High cut-off ({pct(b['within_0.05_of_t_high'])} within 0.05).")
    a = tc["agreement_with_oof"]
    L.append(f"- **Test confirmation (descriptive).** Miss rate at t_screen: {pct(a['fn_rate_at_t_screen']['oof'])} out-of-fold vs {pct(a['fn_rate_at_t_screen']['test'])} on test; "
             f"false-alarm rate {pct(a['fp_rate_at_t_screen']['oof'])} vs {pct(a['fp_rate_at_t_screen']['test'])}. Top missed-case features: out-of-fold {', '.join(a['top5_fn_features_oof'])}; "
             f"test {', '.join(a['top5_fn_features_test'])}. Flagged subgroups: {len(a['flagged_subgroups_oof'])} out-of-fold, {len(a['flagged_subgroups_test'])} on test, {len(a['flagged_in_both'])} in both (lists in the JSON).")
    return L


def subgroup_md(name, r):
    o = r["oof_analysis"]["subgroups"]
    rows = ["| Subgroup | n | Positives | Recall at t_screen (95% CI) | Calibration gap (95% CI) | Flags |", "|---|---|---|---|---|---|"]
    for part, gs in o["partitions"].items():
        for label, g in gs.items():
            if not g["flags"]:
                continue
            rc, gc = g["recall_at_t_screen_ci"], g.get("calibration_gap_ci", {"estimate": None, "ci_low": None, "ci_high": None})
            rec = "n/a" if rc["estimate"] is None else (f"{pct(rc['estimate'])} ({pct(rc['ci_low'])} to {pct(rc['ci_high'])})" if rc["ci_low"] is not None else pct(rc["estimate"]))
            gap = "n/a" if gc["estimate"] is None else f"{gc['estimate']:+.3f} ({gc['ci_low']:+.3f} to {gc['ci_high']:+.3f})"
            rows.append(f"| {part}: {label} | {g['n']} | {g['positives']} | {rec} | {gap} | {'; '.join(g['flags'])} |")
    return ["Flagged or too-small subgroups (out-of-fold):", ""] + rows + [""]


def wording(res):
    d, c = res["diabetes"]["oof_analysis"], res["cvd"]["oof_analysis"]
    rd, rc = d["robustness"], c["robustness"]
    sd = d["subgroups"]["partitions"]["age_band"]
    sc = c["subgroups"]["partitions"]["age_band"]
    return ("> We examined where the frozen models fail using out-of-fold predictions on the training data. Recall at the screening cut-off depends strongly on age: "
            f"for diabetes it is {pct(sd['18-39']['at_t_screen']['recall'])} at ages 18-39 versus {pct(sd['60+']['at_t_screen']['recall'])} at 60+, and for CVD "
            f"{pct(sc['<45']['at_t_screen']['recall'])} under 45 versus {pct(sc['55+']['at_t_screen']['recall'])} at 55+ (exploratory, uncorrected for multiple comparisons). "
            f"Calibration is good in almost every subgroup. Under simulated poor-quality measurements {pct(rd['poor']['metrics']['band_change']['mean'])} (diabetes) and "
            f"{pct(rc['poor']['metrics']['band_change']['mean'])} (CVD) of people change risk band, and diabetes recall at the screening cut-off falls by "
            f"{abs(100 * rd['poor']['metrics']['recall_change_at_t_screen']['mean']):.1f} points. The CVD model also shifts when the hypertension and diabetes inputs are derived "
            "differently from how the training data defined them. These are limitations of the current models, not improvements, and the models have not been validated on Indian field data.")


def write_summary(res, figures_note):
    L = ["# Error analysis of the frozen final models", "",
         "Requested by the mentor. Nothing was changed because of these findings: they are limitations of the current models. "
         "The main analysis uses out-of-fold predictions on training data only. The test set appears only in a short, descriptive confirmation "
         "(it had already been used once for the final evaluation). Subgroup results are exploratory and not corrected for multiple comparisons.", ""]
    for name, label in (("diabetes", "Diabetes"), ("cvd", "CVD (10-year heart disease)")):
        L += [f"## {label}", ""] + describe(name, res[name]) + [""] + subgroup_md(name, res[name])
    L += ["## Limitations we cannot compute here", "",
          "- The diabetes and CVD models were trained on **different populations** (a diabetes dataset and the Framingham-style CVD dataset), so the chained prediction (diabetes result feeding the CVD model) mixes populations.",
          "- There is **no Indian field data**; performance in ASHA screening populations is unknown.",
          "- **Hypothesis, not a finding:** the diabetes label may have been defined using HbA1c, which an ASHA worker cannot measure in the field. We have not confirmed this from the data; if true, the model would rely on a different signal than field measurements provide.",
          "- Measurement noise here is simulated with assumed standard deviations; real field error may differ.",
          "- Subgroup results are small-sample and exploratory; groups marked too small cannot be judged.", "",
          "## Suggested wording for the report", "",
          wording(res), "",
          f"Figures: {figures_note}"]
    with open(os.path.join(RESULTS_DIR, "error_analysis_summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def main():
    t0 = time.time()
    res = {n: analyse(n) for n in NAMES}
    note = make_figures(res)
    write_summary(res, note)
    print(f"\nFigures: {note}\nTotal runtime: {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
