"""Tests for the clean splits made by ml/scripts/prepare_clean_splits.py."""
import os
import hashlib

import joblib
import numpy as np
import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PROCESSED = os.path.join(ROOT, "ml", "data", "processed")
SPLITS = os.path.join(ROOT, "ml", "data", "splits")

# Size and sha256 of the processed pkl files recorded before running the script.
PROCESSED_FINGERPRINT = {
    "diabetes_processed.pkl": (17215656, "9f83b08bf7e209046f4903bd21d5ae7476781f50144c23b6178661e794824e11"),
    "cvd_processed.pkl": (689067, "40932a3791085e6e2691ffd93c377ae8792eaf3083d6837598900a94d9210db4"),
}

CFG = {
    "diabetes": dict(n=66207, shapes=((66207, 14), (16552, 14)), train=(59477, 6730), test=(14869, 1683),
                     prevalence=0.1017, binary=["hypertension", "heart_disease"],
                     groups=["gender_", "smoking_history_"]),
    "cvd": dict(n=3392, shapes=((3392, 12), (848, 12)), train=(2877, 515), test=(719, 129),
                prevalence=0.1518, binary=["sex", "currentSmoker", "BPMeds", "prevalentHyp", "diabetes"],
                groups=[]),
}


def load(name):
    return joblib.load(os.path.join(SPLITS, f"{name}_split.pkl")), joblib.load(
        os.path.join(PROCESSED, f"{name}_processed.pkl"))


@pytest.fixture(scope="module", params=list(CFG))
def ds(request):
    name = request.param
    split, orig = load(name)
    return name, CFG[name], split, orig


def onehot_cols(split, prefix):
    return [c for c in split["feature_names"] if c.startswith(prefix)]


def test_shapes(ds):
    _, cfg, s, _ = ds
    assert s["X_train"].shape == cfg["shapes"][0]
    assert s["X_test"].shape == cfg["shapes"][1]
    assert len(s["y_train"]) == cfg["shapes"][0][0] and len(s["y_test"]) == cfg["shapes"][1][0]


def test_class_counts(ds):
    _, cfg, s, _ = ds
    for key, y in (("train", s["y_train"]), ("test", s["y_test"])):
        assert (int((y == 0).sum()), int((y == 1).sum())) == cfg[key]


def test_train_not_balanced(ds):
    _, cfg, s, _ = ds
    assert s["y_train"].mean() == pytest.approx(cfg["prevalence"], abs=0.0005)
    assert s["y_train"].mean() < 0.2


def test_no_nan_or_inf(ds):
    _, _, s, _ = ds
    for k in ("X_train", "X_test"):
        assert np.isfinite(s[k].to_numpy(dtype=float)).all()


def test_binary_columns_clean_and_cutoff_correct(ds):
    name, cfg, s, orig = ds
    cols = cfg["binary"] + [c for g in cfg["groups"] for c in onehot_cols(s, g)]
    for c in cols:
        for k in ("X_train", "X_test"):
            v = s[k][c].to_numpy(dtype=float)
            assert np.all(np.minimum(np.abs(v), np.abs(v - 1)) < 1e-6), c
    # The synthetic rows after N must contain non-0/1 values in those columns,
    # proving N is the true cutoff. Check the first-N rows of the original are clean too.
    idx = [orig["encoded_feature_order"].index(c) for c in cols]
    scaler = orig["scaler"]
    raw = scaler.inverse_transform(np.asarray(orig["X_train"]))[:, idx]
    n = cfg["n"]
    dist = np.minimum(np.abs(raw), np.abs(raw - 1))
    assert dist[:n].max() < 1e-6
    assert (dist[n:] > 1e-6).any()


def test_onehot_groups_sum_to_one(ds):
    _, cfg, s, _ = ds
    for g in cfg["groups"]:
        cols = onehot_cols(s, g)
        assert cols
        for k in ("X_train", "X_test"):
            assert (s[k][cols].sum(axis=1) == 1).all(), (g, k)


def test_plausible_ranges(ds):
    name, _, s, _ = ds
    for k in ("X_train", "X_test"):
        X = s[k]
        if name == "diabetes":
            assert X["age"].min() >= 18
            assert X["bmi"].min() >= 13
        else:
            assert X["age"].between(30, 70).all()
            assert (X["sysBP"] > X["diaBP"]).all()


def test_processed_files_unchanged():
    for fname, (size, sha) in PROCESSED_FINGERPRINT.items():
        path = os.path.join(PROCESSED, fname)
        assert os.path.getsize(path) == size
        with open(path, "rb") as f:
            assert hashlib.sha256(f.read()).hexdigest() == sha


def test_feature_names_match_original_order(ds):
    _, _, s, orig = ds
    assert s["feature_names"] == list(orig["encoded_feature_order"])
    assert list(s["X_train"].columns) == list(orig["encoded_feature_order"])
    assert list(s["X_test"].columns) == list(orig["encoded_feature_order"])
