"""Equivalence tests: portable v2 artifacts vs the ORIGINAL frozen final_models (training rows only)."""
import hashlib
import json
import os
import sys

import joblib
import numpy as np
import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "backend"))
from app.ml.portable_models import PortableCVDModel, PortableDiabetesModel  # noqa: E402

V2 = os.path.join(ROOT, "backend", "app", "ml", "artifacts", "v2")
MODELS = os.path.join(ROOT, "ml", "scripts", "results", "final_models")
SPLITS = os.path.join(ROOT, "ml", "data", "splits")
NAMES = ["diabetes", "cvd"]
TOL = 1e-6

HASHES = {
    "ml/scripts/results/final_models/cvd_base_pipeline.pkl": "a19b4f1a0dd5a38d2925571b27cfec634f3511f8de0961b1b253cfbf184d6b08",
    "ml/scripts/results/final_models/cvd_calibrator.pkl": "3aee625758dd08fcb20593dd0d87bb02f5b13888fb7bbee4869aad6acf2d588a",
    "ml/scripts/results/final_models/diabetes_base_pipeline.pkl": "6bdf5db0de46435ca20f4d63ab56bdf508f764cdaa5c6ddcd4c04cdc4761d484",
    "ml/scripts/results/final_models/diabetes_calibrator.pkl": "dae3d57f8e806e0f3a15fa83c7331107e1a565454050eda538e87fc3cbfbd266",
    "ml/scripts/results/tuning_cvd.json": "1a1f5188e5f29f4003657ccb7cfb440193bd99ad6a920317dd2ede72d499094f",
    "ml/scripts/results/tuning_diabetes.json": "eab571aea38eb22b66167145adf5de2de776235967e4478b8ca999eaab2ed831",
    "ml/scripts/results/test_evaluation.lock": "fc6ad39bd9e80b9c5ccd6856f4290bc5cbad5f684b6151a9d6b47973b89be019",
    "ml/scripts/results/test_evaluation_cvd.json": "32de7166e80fbedf6d606817b0a00a7700d1c5da022b53ced5a28a6fbd74053b",
    "ml/scripts/results/test_evaluation_diabetes.json": "828e770891d6d6a88731f7a9d5e76e3d4d2cc8aa44b1cc64068fefa9725db4c0",
    "ml/data/processed/cvd_processed.pkl": "40932a3791085e6e2691ffd93c377ae8792eaf3083d6837598900a94d9210db4",
    "ml/data/processed/diabetes_processed.pkl": "9f83b08bf7e209046f4903bd21d5ae7476781f50144c23b6178661e794824e11",
    "ml/data/splits/cvd_split.pkl": "027a8bca3d6fca7255d332b833548cfb2fe42c3d36aafcb946369fec9018b879",
    "ml/data/splits/diabetes_split.pkl": "6ffe34eacb29858c766652437874ba7d4f52a13c4c8d749782ad2bf3a84f32ec",
    "backend/app/ml/artifacts/cvd_artifact.pkl": "0fed08559028be7bff1cff388b1a1ab8709d9c35bb22c23ffe6bc79d0d34e023",
    "backend/app/ml/artifacts/diabetes_artifact.pkl": "9ebe1eb657af06f750a5c52cb65d80dc488ac1757a75a73bfdc88b8dcf450e2f",
}


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def calibrate_original(meta, cal, raw):
    if meta["calibrator_kind"] == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    p = np.clip(raw, 1e-6, 1 - 1e-6)
    return cal.predict_proba(np.log(p / (1 - p)).reshape(-1, 1))[:, 1]


@pytest.fixture(scope="module", params=NAMES)
def ctx(request):
    name = request.param
    base = joblib.load(os.path.join(MODELS, f"{name}_base_pipeline.pkl"))
    cal = joblib.load(os.path.join(MODELS, f"{name}_calibrator.pkl"))
    split = joblib.load(os.path.join(SPLITS, f"{name}_split.pkl"))
    meta = base["metadata"]
    X = split["X_train"][meta["feature_names"]]
    idx = np.random.RandomState(42).choice(len(X), 2000, replace=False)
    Xs = X.iloc[idx].reset_index(drop=True)
    portable = PortableDiabetesModel() if name == "diabetes" else PortableCVDModel()
    return name, base, cal, meta, Xs, portable


def test_probabilities_and_bands_match(ctx):
    name, base, cal, meta, Xs, portable = ctx
    expected = calibrate_original(meta, cal["model"], base["model"].predict_proba(Xs)[:, 1])
    got = np.array([portable.predict_proba_calibrated(Xs.iloc[[i]]) for i in range(len(Xs))])
    assert np.abs(got - expected).max() <= TOL
    exp_band = np.where(expected < meta["t_screen"], "Low", np.where(expected < meta["t_high"], "Medium", "High"))
    # a band can only differ if a probability sits within TOL of a threshold; require exact identity here
    assert [portable.band(p) for p in got] == list(exp_band)
    print(name, "max abs diff", np.abs(got - expected).max())


def test_raw_probability_matches(ctx):
    name, base, cal, meta, Xs, portable = ctx
    expected = base["model"].predict_proba(Xs)[:, 1]
    got = np.array([portable.predict_raw(Xs.iloc[[i]]) for i in range(len(Xs))])
    assert np.abs(got - expected).max() <= TOL


def test_shap_matches_original(ctx):
    name, base, cal, meta, Xs, portable = ctx
    shap = pytest.importorskip("shap")
    rows = Xs.iloc[:60]
    pipe = base["model"]
    scaled = pipe.named_steps["scaler"].transform(rows)
    if name == "cvd":
        ref = shap.LinearExplainer(pipe.named_steps["model"], np.zeros((1, scaled.shape[1]))).shap_values(scaled)
    else:
        ref = shap.TreeExplainer(pipe.named_steps["model"]).shap_values(scaled)
    ref = np.asarray(ref).reshape(len(rows), -1)
    got = np.array([[c["shap_value"] for c in portable.explain(rows.iloc[[i]])] for i in range(len(rows))])
    assert np.abs(got - ref).max() <= TOL
    c = portable.explain(rows.iloc[[0]])
    assert [x["feature"] for x in c] == meta["feature_names"]
    assert np.allclose([x["value"] for x in c], scaled[0], atol=1e-9)


def test_no_pickles_in_v2():
    files = os.listdir(V2)
    assert files and not [f for f in files if f.endswith((".pkl", ".pickle", ".joblib"))]


def test_no_identity_words():
    banned = ("aadhaar", "patient_id", "patient_name", "asha_worker_id")
    for fn in os.listdir(V2):
        if not fn.endswith(".json"):
            continue
        with open(os.path.join(V2, fn), encoding="utf-8") as f:
            text = f.read().lower()
        for w in banned:
            assert w not in text, (fn, w)
        if fn.endswith("_meta.json") or fn == "golden_vectors.json":
            def keys(o):
                if isinstance(o, dict):
                    for k, v in o.items():
                        yield k.lower()
                        yield from keys(v)
                elif isinstance(o, list):
                    for v in o:
                        yield from keys(v)
            assert not {"name", "aadhaar", "patient_id"} & set(keys(json.loads(text)))


@pytest.mark.parametrize("name", NAMES)
def test_source_hashes_recorded_match(name):
    with open(os.path.join(V2, f"{name}_meta.json")) as f:
        meta = json.load(f)
    assert meta["source_sha256"]
    for fn, h in meta["source_sha256"].items():
        assert sha(os.path.join(MODELS, fn)) == h


@pytest.mark.parametrize("rel", list(HASHES))
def test_earlier_files_unchanged(rel):
    assert sha(os.path.join(ROOT, rel)) == HASHES[rel]
