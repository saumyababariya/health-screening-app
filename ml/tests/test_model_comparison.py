"""Tests for ml/scripts/compare_models.py (leak-free model comparison)."""
import hashlib
import importlib.util
import json
import os

import numpy as np
import pandas as pd
import pytest
from imblearn.base import BaseSampler
from imblearn.pipeline import Pipeline
from imblearn.over_sampling import SMOTE
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRIPT = os.path.join(ROOT, "ml", "scripts", "compare_models.py")
RESULTS = os.path.join(ROOT, "ml", "scripts", "results")

# SHA-256 recorded before Task 2 (Task 1 outputs and the processed pkl files).
HASHES = {
    "ml/data/splits/cvd_split.pkl": "027a8bca3d6fca7255d332b833548cfb2fe42c3d36aafcb946369fec9018b879",
    "ml/data/splits/diabetes_split.pkl": "6ffe34eacb29858c766652437874ba7d4f52a13c4c8d749782ad2bf3a84f32ec",
    "ml/data/processed/cvd_processed.pkl": "40932a3791085e6e2691ffd93c377ae8792eaf3083d6837598900a94d9210db4",
    "ml/data/processed/diabetes_processed.pkl": "9f83b08bf7e209046f4903bd21d5ae7476781f50144c23b6178661e794824e11",
}


def load_script():
    spec = importlib.util.spec_from_file_location("compare_models", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


cm = load_script()
Y = np.array([0] * 90 + [1] * 10)


@pytest.mark.parametrize("model_name", cm.MODELS)
@pytest.mark.parametrize("strategy", cm.STRATEGIES)
def test_pipeline_steps(model_name, strategy):
    pipe = cm.build_pipeline(model_name, strategy, Y)
    names = [n for n, _ in pipe.steps]
    assert names == (["scaler", "smote", "model"] if strategy == "smote" else ["scaler", "model"])
    assert isinstance(pipe.steps[0][1], StandardScaler)
    if strategy == "smote":
        assert isinstance(pipe.steps[1][1], SMOTE)
        assert getattr(pipe.steps[-1][1], "class_weight", None) is None
        if model_name == "xgboost":
            assert pipe.steps[-1][1].scale_pos_weight == 1.0


def test_weights_strategy_settings():
    assert cm.build_pipeline("logreg", "weights", Y).named_steps["model"].class_weight == "balanced"
    assert cm.build_pipeline("random_forest", "weights", Y).named_steps["model"].class_weight == "balanced_subsample"
    assert cm.build_pipeline("xgboost", "weights", Y).named_steps["model"].scale_pos_weight == pytest.approx(9.0)


class SpySampler(BaseSampler):
    """Oversamples positives by duplication and records the row ids it sees (column 0 = row id)."""
    _sampling_type = "over-sampling"
    _parameter_constraints = {}
    seen = []

    def _fit_resample(self, X, y):
        X = np.asarray(X)
        SpySampler.seen.append(X[:, 0].copy())
        pos = np.where(y == 1)[0]
        extra = np.random.RandomState(0).choice(pos, size=(y == 0).sum() - len(pos))
        return np.vstack([X, X[extra]]), np.concatenate([y, y[extra]])


def test_validation_fold_never_seen_by_fit_or_resampling():
    rng = np.random.RandomState(0)
    n = 400
    y = np.array([0] * 360 + [1] * 40)
    X = pd.DataFrame({"row_id": np.arange(n, dtype=float), "a": rng.randn(n), "b": rng.randn(n) + y})
    for tr, va in StratifiedKFold(5, shuffle=True, random_state=0).split(X, y):
        SpySampler.seen = []
        pipe = Pipeline([("spy", SpySampler()), ("scaler", StandardScaler()), ("model", LogisticRegression())])
        cm.run_fold(pipe, X, y, tr, va)
        assert len(SpySampler.seen) == 1
        seen = set(SpySampler.seen[0])
        assert seen == set(X["row_id"].iloc[tr])  # exactly the training rows
        assert seen.isdisjoint(set(X["row_id"].iloc[va]))
        # Validation fold is untouched: original class ratio, no resampling applied.
        assert y[va].mean() == pytest.approx(y.mean(), abs=0.01)


def test_script_never_touches_test_data():
    src = open(SCRIPT, encoding="utf-8").read()
    assert "X_test" not in src and "y_test" not in src


def _load_results():
    out = {}
    for name in ("diabetes", "cvd"):
        with open(os.path.join(RESULTS, f"model_comparison_{name}.json")) as f:
            out[name] = json.load(f)
    return out


def _no_test_keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert "test" not in k.lower(), k
            _no_test_keys(v)
    elif isinstance(obj, list):
        for v in obj:
            _no_test_keys(v)


@pytest.mark.parametrize("name", ["diabetes", "cvd"])
def test_result_json(name):
    r = _load_results()[name]
    assert len(r["candidates"]) == 6
    assert set(r["candidates"]) == {f"{m}__{s}" for m in cm.MODELS for s in cm.STRATEGIES}
    assert cm.LEAKY_NAME in r and cm.LEAKY_NAME not in r["candidates"]
    expected_folds = r["cv"]["n_splits"] * r["cv"]["n_repeats_used"]
    for c in list(r["candidates"].values()) + [r[cm.LEAKY_NAME]]:
        assert c["n_folds"] == expected_folds
        for m in cm.METRICS:
            assert 0 <= c[m]["mean"] <= 1
            assert 0 <= c[m]["std"]
            assert c[m]["std"] <= 1
    _no_test_keys(r)
    assert {"scikit-learn", "imbalanced-learn", "xgboost"} <= set(r["versions"])
    best = max(c["pr_auc"]["mean"] for c in r["candidates"].values())
    assert best > r["train_prevalence"]


def test_summary_md():
    with open(os.path.join(RESULTS, "model_comparison_summary.md"), encoding="utf-8") as f:
        text = f.read()
    assert "diabetes" in text and "cvd" in text and "LEAKY_REFERENCE" in text


@pytest.mark.parametrize("rel", list(HASHES))
def test_inputs_unchanged(rel):
    with open(os.path.join(ROOT, rel), "rb") as f:
        assert hashlib.sha256(f.read()).hexdigest() == HASHES[rel]
