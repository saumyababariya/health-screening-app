"""
One-time held-out test evaluation of the FROZEN final models (Task 4)
=====================================================================
Loads the saved base pipelines + calibrators from ml/scripts/results/final_models/ and the
thresholds stored in tuning_<dataset>.json, and scores them on the untouched test split.

Nothing is trained, tuned, recalibrated or re-thresholded here. A lock file records that the
evaluation has been done; a second run is refused unless --allow-reevaluation is passed.

Run from the repo root:
    python ml/scripts/evaluate_on_test.py [--allow-reevaluation]
"""

import argparse
import datetime
import hashlib
import json
import os
import sys
import time

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

RANDOM_STATE = 42
N_BOOT = 2000
ECE_BINS = {"diabetes": 10, "cvd": 5}  # CVD has only 848 test rows
NAMES = ["diabetes", "cvd"]

SPLITS_DIR = os.path.join("ml", "data", "splits")
PROCESSED_DIR = os.path.join("ml", "data", "processed")
RESULTS_DIR = os.path.join("ml", "scripts", "results")
MODELS_DIR = os.path.join(RESULTS_DIR, "final_models")
FIG_DIR = os.path.join(RESULTS_DIR, "figures")
LOCK_PATH = os.path.join(RESULTS_DIR, "test_evaluation.lock")


# ---------------------------------------------------------------- helpers
def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def model_files():
    return [os.path.join(MODELS_DIR, f"{n}_{k}.pkl") for n in NAMES for k in ("base_pipeline", "calibrator")]


def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def calibrate(meta, cal, raw):
    """Apply the frozen calibrator using the input convention stored in its metadata."""
    if meta["calibrator_kind"] == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    return cal.predict_proba(logit(raw).reshape(-1, 1))[:, 1]


def reliability(p, y, bins):
    b = pd.qcut(pd.Series(p).rank(method="first"), bins, labels=False)
    rows = []
    for i in range(bins):
        m = (b == i).to_numpy()
        rows.append({"bin": i + 1, "n": int(m.sum()), "mean_predicted": float(p[m].mean()),
                     "observed_rate": float(y[m].mean())})
    ece = sum(r["n"] / len(y) * abs(r["mean_predicted"] - r["observed_rate"]) for r in rows)
    return rows, float(ece)


def confusion(p, y, t):
    pred = p >= t
    tp = int((pred & (y == 1)).sum()); fp = int((pred & (y == 0)).sum())
    fn = int((~pred & (y == 1)).sum()); tn = int((~pred & (y == 0)).sum())
    return tp, fp, fn, tn


def ratios(tp, fp, fn, tn):
    prec = tp / (tp + fp) if tp + fp else float("nan")
    rec = tp / (tp + fn) if tp + fn else float("nan")
    spec = tn / (tn + fp) if tn + fp else float("nan")
    f1 = 2 * prec * rec / (prec + rec) if tp > 0 else 0.0
    return prec, rec, spec, f1


def ci(samples, estimate):
    lo, hi = np.nanpercentile(samples, [2.5, 97.5])
    return {"estimate": float(estimate), "ci_low": float(lo), "ci_high": float(hi)}


def bands(p, y, t_screen, t_high):
    masks = {"Low": p < t_screen, "Medium": (p >= t_screen) & (p < t_high), "High": p >= t_high}
    return {k: {"share": float(m.mean()), "n": int(m.sum()),
                "observed_event_rate": float(y[m].mean()) if m.any() else None} for k, m in masks.items()}


def point_metrics(p, y, ts):
    """All metrics that get a bootstrap CI, as a flat dict."""
    out = {"roc_auc": roc_auc_score(y, p), "pr_auc": average_precision_score(y, p), "brier": brier_score_loss(y, p)}
    for label, t in ts.items():
        prec, rec, _, _ = ratios(*confusion(p, y, t))
        out[f"precision_{label}"], out[f"recall_{label}"] = prec, rec
    return out


# ---------------------------------------------------------------- old production model (read-only comparison)
def load_old(name, y_new, X_new):
    try:
        proc = joblib.load(os.path.join(PROCESSED_DIR, f"{name}_processed.pkl"))
        old_model = joblib.load(os.path.join(RESULTS_DIR, f"{name}_tuned_model.pkl"))
        y_old = np.asarray(proc["y_test"]).astype(int).ravel()
        if not np.array_equal(y_old, y_new):
            return None, "old y_test does not equal new y_test row for row"
        # stronger alignment check: un-scaled old rows must equal the new test rows
        restored = proc["scaler"].inverse_transform(np.asarray(proc["X_test"]))
        if not np.allclose(restored, X_new.to_numpy(dtype=float), atol=1e-3):
            return None, "old X_test (un-scaled) does not match new X_test"
        return old_model.predict_proba(np.asarray(proc["X_test"]))[:, 1], None
    except Exception as e:  # comparison is optional; report why it was skipped
        return None, f"could not load old model/data: {e!r}"


# ---------------------------------------------------------------- per dataset
def evaluate_dataset(name):
    t_start = time.time()
    with open(os.path.join(RESULTS_DIR, f"tuning_{name}.json")) as f:
        tuning = json.load(f)
    base = joblib.load(os.path.join(MODELS_DIR, f"{name}_base_pipeline.pkl"))
    cal = joblib.load(os.path.join(MODELS_DIR, f"{name}_calibrator.pkl"))
    meta = base["metadata"]
    t_screen, t_high = tuning["thresholds"]["t_screen"], tuning["thresholds"]["t_high"]
    assert (meta["t_screen"], meta["t_high"]) == (t_screen, t_high), "thresholds in metadata and tuning JSON differ"

    split = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    X, y = split["X_test"][meta["feature_names"]], np.asarray(split["y_test"]).astype(int)
    print(f"\n=== {name}: test {X.shape}, positives {int(y.sum())} ===")

    p = calibrate(meta, cal["model"], base["model"].predict_proba(X)[:, 1])
    assert np.isfinite(p).all()
    ts = {"screen": t_screen, "high": t_high}
    point = point_metrics(p, y, ts)

    old_p, old_skip = load_old(name, y, X)
    if old_p is not None:
        old_point = point_metrics(old_p, y, {"half": 0.5})
        with open(os.path.join(RESULTS_DIR, f"{name}_model_results.json")) as f:
            old_json = json.load(f)["tuned_model_metrics"]["test"]
        assert abs(old_point["roc_auc"] - old_json["roc_auc"]) < 1e-6, "old ROC-AUC does not reproduce"
    print(f"  old-model comparison: {'ok' if old_p is not None else 'skipped: ' + old_skip}")

    # ---- paired bootstrap over test rows
    rs = np.random.RandomState(RANDOM_STATE)
    n = len(y)
    boots, old_boots = [], []
    for _ in range(N_BOOT):
        idx = rs.randint(0, n, n)
        boots.append(point_metrics(p[idx], y[idx], ts))
        if old_p is not None:
            old_boots.append(point_metrics(old_p[idx], y[idx], {"half": 0.5}))
    col = lambda rows, k: np.array([r[k] for r in rows])

    bins = ECE_BINS[name]
    table, ece = reliability(p, y, bins)
    ece_boot = []
    rs2 = np.random.RandomState(RANDOM_STATE)
    for _ in range(N_BOOT):
        idx = rs2.randint(0, n, n)
        ece_boot.append(reliability(p[idx], y[idx], bins)[1])

    result = {
        "dataset": name, "uses_test_data": True, "frozen_models": True,
        "n_test": int(n), "n_test_positives": int(y.sum()), "test_prevalence": float(y.mean()),
        "bootstrap": {"n_resamples": N_BOOT, "random_state": RANDOM_STATE, "unit": "test rows", "interval": "percentile 95%"},
        "frozen_thresholds": {"t_screen": t_screen, "t_high": t_high,
                              "recall_target": tuning["thresholds"]["recall_target"],
                              "precision_target": tuning["thresholds"]["precision_target"]},
        "versions": {"scikit-learn": sklearn.__version__, "numpy": np.__version__},
        "threshold_free": {
            "roc_auc": ci(col(boots, "roc_auc"), point["roc_auc"]),
            "pr_auc": ci(col(boots, "pr_auc"), point["pr_auc"]),
            "brier": ci(col(boots, "brier"), point["brier"]),
            "ece": ci(np.array(ece_boot), ece), "ece_bins": bins, "calibration_table": table,
        },
    }
    for label, t in ts.items():
        tp, fp, fn, tn = confusion(p, y, t)
        prec, rec, spec, f1 = ratios(tp, fp, fn, tn)
        result[f"at_t_{label}"] = {
            "threshold": t, "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
            "precision": ci(col(boots, f"precision_{label}"), prec),
            "recall": ci(col(boots, f"recall_{label}"), rec),
            "specificity": float(spec), "f1": float(f1), "share_flagged": float((p >= t).mean()),
        }
    result["bands"] = bands(p, y, t_screen, t_high)

    # ---- out-of-fold expectation vs test
    oof_t = tuning["thresholds"]
    comp = {}
    for label in ("screen", "high"):
        for m in ("precision", "recall"):
            oof_v = oof_t[f"at_t_{label}"][m]
            c = result[f"at_t_{label}"][m]
            comp[f"{m}_at_t_{label}"] = {
                "oof": oof_v, "test": c["estimate"], "test_ci": [c["ci_low"], c["ci_high"]],
                "oof_inside_test_ci": bool(c["ci_low"] <= oof_v <= c["ci_high"])}
    oof_cal = tuning["calibration"]
    comp["pr_auc"] = {"oof": oof_cal["oof_pr_auc_raw"], "test": result["threshold_free"]["pr_auc"]["estimate"],
                      "test_ci": [result["threshold_free"]["pr_auc"]["ci_low"], result["threshold_free"]["pr_auc"]["ci_high"]]}
    comp["pr_auc"]["oof_inside_test_ci"] = bool(comp["pr_auc"]["test_ci"][0] <= comp["pr_auc"]["oof"] <= comp["pr_auc"]["test_ci"][1])
    comp["brier_calibrated"] = {"oof_cross_fitted": oof_cal["calibrated_cross_fitted"]["brier"],
                                "test": result["threshold_free"]["brier"]["estimate"]}
    comp["band_event_rates"] = {k: {"oof": oof_t["bands"][k]["observed_event_rate"],
                                    "test": result["bands"][k]["observed_event_rate"]} for k in ("Low", "Medium", "High")}
    result["oof_vs_test"] = comp

    # ---- previous production model
    if old_p is not None:
        old_tp, old_fp, old_fn, old_tn = confusion(old_p, y, 0.5)
        o_prec, o_rec, _, o_f1 = ratios(old_tp, old_fp, old_fn, old_tn)
        diff = lambda k: ci(col(boots, k) - col(old_boots, k), point[k] - old_point[k])
        result["old_model"] = {
            "description": "previous production model (Random Forest trained on SMOTE-balanced data), threshold 0.5",
            "json_reported_test_metrics": old_json,
            "roc_auc": ci(col(old_boots, "roc_auc"), old_point["roc_auc"]),
            "pr_auc": ci(col(old_boots, "pr_auc"), old_point["pr_auc"]),
            "precision_at_0.5": ci(col(old_boots, "precision_half"), o_prec),
            "recall_at_0.5": ci(col(old_boots, "recall_half"), o_rec), "f1_at_0.5": float(o_f1),
            "paired_difference_new_minus_old": {"roc_auc": diff("roc_auc"), "pr_auc": diff("pr_auc")},
        }
    else:
        result["old_model"] = {"skipped": True, "reason": old_skip, "json_reported_test_metrics": None}

    result["runtime_minutes"] = round((time.time() - t_start) / 60, 1)
    check_finite(result)
    return result, p


def check_finite(obj):
    if isinstance(obj, dict):
        for v in obj.values():
            check_finite(v)
    elif isinstance(obj, list):
        for v in obj:
            check_finite(v)
    elif isinstance(obj, float):
        assert np.isfinite(obj), "NaN/inf in results"


# ---------------------------------------------------------------- summary + figures
def pct(x):
    return f"{100 * x:.1f}%"


def f3(c):
    return f"{c['estimate']:.3f} ({c['ci_low']:.3f} to {c['ci_high']:.3f})"


def p1(c):
    return f"{pct(c['estimate'])} ({pct(c['ci_low'])} to {pct(c['ci_high'])})"


def write_summary(res, figures_note):
    L = ["# Held-out test evaluation of the frozen final models", "",
         "This is the first and only evaluation of the final models on the test sets. The models, calibrators and thresholds "
         "were frozen before this run (nothing was retrained, recalibrated or re-thresholded). All ranges are 95% bootstrap "
         f"intervals ({N_BOOT} resamples of test rows).", ""]
    labels = {"diabetes": "Diabetes", "cvd": "CVD (10-year heart disease)"}
    for name in NAMES:
        r = res[name]
        tf, s, h, o = r["threshold_free"], r["at_t_screen"], r["at_t_high"], r["old_model"]
        L += [f"## {labels[name]}", "",
              f"Test set: {r['n_test']} people, {r['n_test_positives']} with the condition ({pct(r['test_prevalence'])}).", "",
              "### Old model vs new model", ""]
        if o.get("skipped"):
            L += [f"Comparison skipped: {o['reason']}", ""]
        else:
            d = o["paired_difference_new_minus_old"]
            L += ["| Metric | Old model (Random Forest on SMOTE data, cut-off 0.5) | New model (frozen) |", "|---|---|---|",
                  f"| ROC-AUC | {f3(o['roc_auc'])} | {f3(tf['roc_auc'])} |",
                  f"| PR-AUC | {f3(o['pr_auc'])} | {f3(tf['pr_auc'])} |",
                  f"| Recall | {p1(o['recall_at_0.5'])} at 0.5 | {p1(s['recall'])} at t_screen |",
                  f"| Precision | {p1(o['precision_at_0.5'])} at 0.5 | {p1(s['precision'])} at t_screen |", "",
                  f"Paired difference (new minus old): ROC-AUC {f3(d['roc_auc'])}; PR-AUC {f3(d['pr_auc'])}. "
                  + ("The ROC-AUC interval excludes zero." if d["roc_auc"]["ci_low"] > 0 or d["roc_auc"]["ci_high"] < 0
                     else "The ROC-AUC interval includes zero, so the difference is not clearly real."),
                  "The old and new models use different cut-offs, so recall and precision are not like-for-like; "
                  "the AUCs are the fair comparison.", ""]
        L += ["### New model: test metrics", "", "| Metric | Value (95% CI) |", "|---|---|",
              f"| ROC-AUC | {f3(tf['roc_auc'])} |", f"| PR-AUC | {f3(tf['pr_auc'])} |",
              f"| Brier score | {tf['brier']['estimate']:.4f} ({tf['brier']['ci_low']:.4f} to {tf['brier']['ci_high']:.4f}) |",
              f"| Calibration error (ECE, {tf['ece_bins']} bins) | {tf['ece']['estimate']:.4f} ({tf['ece']['ci_low']:.4f} to {tf['ece']['ci_high']:.4f}) |", "",
              "| At cut-off | Recall | Precision | Specificity | F1 | Share flagged | TP / FP / FN / TN |", "|---|---|---|---|---|---|---|"]
        for lab, x in (("t_screen = %.2f" % s["threshold"], s), ("t_high = %.2f" % h["threshold"], h)):
            cm = x["confusion_matrix"]
            L.append(f"| {lab} | {p1(x['recall'])} | {p1(x['precision'])} | {pct(x['specificity'])} | {x['f1']:.3f} | "
                     f"{pct(x['share_flagged'])} | {cm['tp']} / {cm['fp']} / {cm['fn']} / {cm['tn']} |")
        L += ["", "### Risk bands on the test set", "", "| Band | Share of people | Observed rate (test) | Observed rate (out-of-fold) |", "|---|---|---|---|"]
        for k in ("Low", "Medium", "High"):
            ev = r["oof_vs_test"]["band_event_rates"][k]
            L.append(f"| {k} | {pct(r['bands'][k]['share'])} | {pct(ev['test'])} | {pct(ev['oof'])} |")
        L += ["", "### In the field", "",
              f"Using the screening cut-off (t_screen = {s['threshold']:.2f}), the model flags **{pct(s['share_flagged'])}** of screened adults "
              f"and catches **{pct(s['recall']['estimate'])}** of true cases (range {pct(s['recall']['ci_low'])} to {pct(s['recall']['ci_high'])}). "
              f"Of the people flagged, {pct(s['precision']['estimate'])} truly have the condition. "
              f"The High band (t_high = {h['threshold']:.2f}) is {pct(h['share_flagged'])} of people, of whom {pct(h['precision']['estimate'])} truly have the condition.", "",
              "### Does the test result match the out-of-fold expectation?", "",
              "| Quantity | Out-of-fold (training) | Test | Out-of-fold value inside test 95% CI? |", "|---|---|---|---|"]
        for key, lab in (("recall_at_t_screen", "Recall at t_screen"), ("precision_at_t_screen", "Precision at t_screen"),
                         ("recall_at_t_high", "Recall at t_high"), ("precision_at_t_high", "Precision at t_high"), ("pr_auc", "PR-AUC")):
            c = r["oof_vs_test"][key]
            L.append(f"| {lab} | {c['oof']:.3f} | {c['test']:.3f} | {'yes' if c['oof_inside_test_ci'] else 'NO'} |")
        inside = [c["oof_inside_test_ci"] for k, c in r["oof_vs_test"].items() if isinstance(c, dict) and "oof_inside_test_ci" in c]
        L += ["", ("All out-of-fold estimates fall inside the test intervals, so the test result agrees with what cross-validation predicted."
                   if all(inside) else
                   "Some out-of-fold estimates fall OUTSIDE the test intervals (marked NO), so the test result differs from what cross-validation predicted. "
                   "Nothing was adjusted; this is reported as found."), ""]
    L += ["## Caveats", "",
          f"- CVD has only {res['cvd']['n_test_positives']} positive cases in the test set, so its intervals are wide; CVD discrimination is modest.",
          "- Out-of-fold numbers come from the training data; the test set is a single sample, so some difference is expected from chance alone.",
          "- This is a screening aid, not a diagnosis. People in the Low band can still have the condition (see observed rates).",
          "- CVD inputs were median-imputed before modelling (see docs/ml_data_lineage.md).",
          f"- Figures: {figures_note}"]
    with open(os.path.join(RESULTS_DIR, "test_evaluation_summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def make_figures(res, probs, ys):
    """Optional PNGs. Skipped when matplotlib is not installed."""
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from sklearn.metrics import precision_recall_curve, roc_curve
    except ImportError:
        return "skipped (matplotlib is not installed)"
    os.makedirs(FIG_DIR, exist_ok=True)
    plt.rcParams.update({"font.size": 13})
    for name in NAMES:
        r, p, y = res[name], probs[name], ys[name]
        tab = r["threshold_free"]["calibration_table"]
        fig, ax = plt.subplots(figsize=(7, 6))
        ax.plot([0, 1], [0, 1], "--", color="grey", label="Perfect calibration")
        ax.plot([t["mean_predicted"] for t in tab], [t["observed_rate"] for t in tab], "o-", label="Frozen model (test)")
        ax.set(title=f"{name}: reliability diagram (test set)", xlabel="Mean predicted probability", ylabel="Observed event rate")
        ax.legend(); fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"{name}_reliability.png"), dpi=150); plt.close(fig)

        prec, rec, _ = precision_recall_curve(y, p)
        fig, ax = plt.subplots(figsize=(7, 6))
        ax.plot(rec, prec, label="Precision-recall curve")
        for key, lab in (("at_t_screen", "t_screen"), ("at_t_high", "t_high")):
            ax.plot(r[key]["recall"]["estimate"], r[key]["precision"]["estimate"], "o", markersize=10,
                    label=f"{lab} = {r[key]['threshold']:.2f}")
        ax.set(title=f"{name}: precision-recall (test set)", xlabel="Recall", ylabel="Precision")
        ax.legend(); fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"{name}_pr_curve.png"), dpi=150); plt.close(fig)

        fpr, tpr, _ = roc_curve(y, p)
        fig, ax = plt.subplots(figsize=(7, 6))
        ax.plot(fpr, tpr, label=f"AUC = {r['threshold_free']['roc_auc']['estimate']:.3f}")
        ax.plot([0, 1], [0, 1], "--", color="grey")
        ax.set(title=f"{name}: ROC curve (test set)", xlabel="False positive rate", ylabel="True positive rate")
        ax.legend(); fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, f"{name}_roc.png"), dpi=150); plt.close(fig)

    leaky, honest = [], []
    for name in NAMES:
        with open(os.path.join(RESULTS_DIR, f"model_comparison_{name}.json")) as f:
            c = json.load(f)
        leaky.append(c["LEAKY_REFERENCE_rf_smote_before_cv"]["pr_auc"]["mean"])
        honest.append(max(v["pr_auc"]["mean"] for v in c["candidates"].values()))
    fig, ax = plt.subplots(figsize=(8, 6))
    x = np.arange(2)
    ax.bar(x - 0.2, leaky, 0.4, label="Leaky (SMOTE before CV)")
    ax.bar(x + 0.2, honest, 0.4, label="Honest (best candidate)")
    ax.set(xticks=x, xticklabels=["Diabetes", "CVD"], ylabel="CV PR-AUC", title="Leaky vs honest cross-validation PR-AUC")
    ax.legend(); fig.tight_layout(); fig.savefig(os.path.join(FIG_DIR, "leaky_vs_honest_cv.png"), dpi=150); plt.close(fig)
    return f"saved to {FIG_DIR}"


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--allow-reevaluation", action="store_true")
    args = ap.parse_args()

    # Guard first: refuse before writing or changing anything.
    count = 0
    if os.path.exists(LOCK_PATH):
        if not args.allow_reevaluation:
            print(f"REFUSED: {LOCK_PATH} exists; the test set was already used. Use --allow-reevaluation to override.")
            sys.exit(2)
        with open(LOCK_PATH) as f:
            lock = json.load(f)
        count = lock.get("reevaluation_count", 0) + 1
        for path in model_files():
            if sha256(path) != lock["model_sha256"][os.path.basename(path)]:
                print(f"STOP: {path} differs from the frozen hash in the lock file.")
                sys.exit(3)
    for path in model_files():
        if not os.path.exists(path):
            print(f"STOP: missing final model file {path}")
            sys.exit(3)

    t0 = time.time()
    res, probs, ys = {}, {}, {}
    for name in NAMES:
        res[name], probs[name] = evaluate_dataset(name)
        ys[name] = np.asarray(joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))["y_test"]).astype(int)
        res[name]["reevaluation_count"] = count
    figures_note = make_figures(res, probs, ys)
    for name in NAMES:
        res[name]["figures"] = figures_note
        with open(os.path.join(RESULTS_DIR, f"test_evaluation_{name}.json"), "w") as f:
            json.dump(res[name], f, indent=2)
    write_summary(res, figures_note)

    lock = {"timestamp": datetime.datetime.now().isoformat(timespec="seconds"),
            "model_sha256": {os.path.basename(p): sha256(p) for p in model_files()},
            "frozen_thresholds": {n: res[n]["frozen_thresholds"] for n in NAMES},
            "reevaluation_count": count}
    with open(LOCK_PATH, "w") as f:
        json.dump(lock, f, indent=2)
    print(f"\nFigures: {figures_note}\nTotal runtime: {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
