"""Tests for ml/scripts/tune_calibrate.py (tuning, calibration, thresholds)."""
import hashlib
import json
import os

import joblib
import numpy as np
import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRIPT = os.path.join(ROOT, "ml", "scripts", "tune_calibrate.py")
RESULTS = os.path.join(ROOT, "ml", "scripts", "results")
MODELS = os.path.join(RESULTS, "final_models")
SPLITS = os.path.join(ROOT, "ml", "data", "splits")

# SHA-256 recorded before Task 3 (Task 1 outputs, processed pkls).
HASHES = {
    "ml/data/splits/cvd_split.pkl": "027a8bca3d6fca7255d332b833548cfb2fe42c3d36aafcb946369fec9018b879",
    "ml/data/splits/diabetes_split.pkl": "6ffe34eacb29858c766652437874ba7d4f52a13c4c8d749782ad2bf3a84f32ec",
    "ml/data/processed/cvd_processed.pkl": "40932a3791085e6e2691ffd93c377ae8792eaf3083d6837598900a94d9210db4",
    "ml/data/processed/diabetes_processed.pkl": "9f83b08bf7e209046f4903bd21d5ae7476781f50144c23b6178661e794824e11",
}
NAMES = ["diabetes", "cvd"]


def load_json(name):
    with open(os.path.join(RESULTS, f"tuning_{name}.json")) as f:
        return json.load(f)


def test_script_never_touches_test_data():
    with open(SCRIPT, encoding="utf-8") as f:
        src = f.read()
    assert "X_test" not in src and "y_test" not in src


@pytest.mark.parametrize("name", NAMES)
def test_json_basics(name):
    r = load_json(name)
    assert r["uses_test_data"] is False
    assert r["tuning"]["best_params"] and r["tuning"]["chosen_params"]
    assert {"scikit-learn", "xgboost"} <= set(r["versions"])


@pytest.mark.parametrize("name", NAMES)
def test_calibration_improves_brier(name):
    c = load_json(name)["calibration"]
    assert c["calibrated_cross_fitted"]["brier"] <= c["raw"]["brier"]
    assert c["calibrated_in_sample"]["brier"] <= c["raw"]["brier"]


@pytest.mark.parametrize("name", NAMES)
def test_thresholds_and_bands(name):
    t = load_json(name)["thresholds"]
    assert 0 < t["t_screen"] < t["t_high"] < 1
    assert sum(b["share"] for b in t["bands"].values()) == pytest.approx(1.0)
    assert t["at_t_screen"]["recall"] >= t["recall_target"] - 1e-9
    if not t["precision_target_fallback_used"]:
        assert t["at_t_high"]["precision"] >= t["precision_target"] - 1e-9
    rates = [t["bands"][k]["observed_event_rate"] for k in ("Low", "Medium", "High")]
    assert rates[0] <= rates[1] <= rates[2]  # risk rises across the bands


def load_models(name):
    base = joblib.load(os.path.join(MODELS, f"{name}_base_pipeline.pkl"))
    cal = joblib.load(os.path.join(MODELS, f"{name}_calibrator.pkl"))
    return base, cal


def calibrate(meta, cal, raw):
    if meta["calibrator_kind"] == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    p = np.clip(raw, 1e-6, 1 - 1e-6)
    return cal.predict_proba(np.log(p / (1 - p)).reshape(-1, 1))[:, 1]


@pytest.mark.parametrize("name", NAMES)
def test_saved_models_predict(name):
    base, cal = load_models(name)
    meta = base["metadata"]
    split = joblib.load(os.path.join(SPLITS, f"{name}_split.pkl"))
    X5 = split["X_train"].iloc[:5][meta["feature_names"]]
    assert meta["feature_names"] == split["feature_names"]
    raw = base["model"].predict_proba(X5)[:, 1]
    assert raw.shape == (5,)
    p = calibrate(meta, cal["model"], raw)
    assert ((p >= 0) & (p <= 1)).all()
    assert meta["uses_test_data"] is False


@pytest.mark.parametrize("name", NAMES)
def test_calibrator_monotone(name):
    base, cal = load_models(name)
    grid = np.linspace(0.0, 1.0, 501)
    p = calibrate(base["metadata"], cal["model"], grid)
    assert ((p >= 0) & (p <= 1)).all()
    # tolerance: isotonic interpolation returns float32, so allow ~1e-6 rounding noise
    assert (np.diff(p) >= -1e-6).all()


@pytest.mark.parametrize("name", NAMES)
def test_no_smote_in_final_models(name):
    base, _ = load_models(name)
    steps = [n for n, _ in base["model"].steps]
    assert steps == ["scaler", "model"]
    assert "smote" not in " ".join(str(type(s)).lower() for _, s in base["model"].steps)


def test_summary_md():
    with open(os.path.join(RESULTS, "tuning_summary.md"), encoding="utf-8") as f:
        text = f.read()
    assert "Diabetes" in text and "CVD" in text and "Brier" in text


@pytest.mark.parametrize("rel", list(HASHES))
def test_inputs_unchanged(rel):
    with open(os.path.join(ROOT, rel), "rb") as f:
        assert hashlib.sha256(f.read()).hexdigest() == HASHES[rel]
