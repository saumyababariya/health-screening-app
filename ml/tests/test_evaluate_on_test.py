"""Tests for ml/scripts/evaluate_on_test.py (one-time held-out evaluation of frozen models)."""
import glob
import hashlib
import json
import os
import subprocess
import sys

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRIPT = os.path.join(ROOT, "ml", "scripts", "evaluate_on_test.py")
RESULTS = os.path.join(ROOT, "ml", "scripts", "results")
NAMES = ["diabetes", "cvd"]
EXPECTED = {"diabetes": (16552, 1683), "cvd": (848, 129)}

# SHA-256 recorded before Task 4 (frozen models, tuning results, Task 1 splits, processed pkls).
HASHES = {
    "ml/scripts/results/final_models/cvd_base_pipeline.pkl": "a19b4f1a0dd5a38d2925571b27cfec634f3511f8de0961b1b253cfbf184d6b08",
    "ml/scripts/results/final_models/cvd_calibrator.pkl": "3aee625758dd08fcb20593dd0d87bb02f5b13888fb7bbee4869aad6acf2d588a",
    "ml/scripts/results/final_models/diabetes_base_pipeline.pkl": "6bdf5db0de46435ca20f4d63ab56bdf508f764cdaa5c6ddcd4c04cdc4761d484",
    "ml/scripts/results/final_models/diabetes_calibrator.pkl": "dae3d57f8e806e0f3a15fa83c7331107e1a565454050eda538e87fc3cbfbd266",
    "ml/scripts/results/tuning_cvd.json": "1a1f5188e5f29f4003657ccb7cfb440193bd99ad6a920317dd2ede72d499094f",
    "ml/scripts/results/tuning_diabetes.json": "eab571aea38eb22b66167145adf5de2de776235967e4478b8ca999eaab2ed831",
    "ml/data/processed/cvd_processed.pkl": "40932a3791085e6e2691ffd93c377ae8792eaf3083d6837598900a94d9210db4",
    "ml/data/processed/diabetes_processed.pkl": "9f83b08bf7e209046f4903bd21d5ae7476781f50144c23b6178661e794824e11",
    "ml/data/splits/cvd_split.pkl": "027a8bca3d6fca7255d332b833548cfb2fe42c3d36aafcb946369fec9018b879",
    "ml/data/splits/diabetes_split.pkl": "6ffe34eacb29858c766652437874ba7d4f52a13c4c8d749782ad2bf3a84f32ec",
}


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def load(path):
    with open(path) as f:
        return json.load(f)


def result(name):
    return load(os.path.join(RESULTS, f"test_evaluation_{name}.json"))


def test_script_is_frozen():
    with open(SCRIPT, encoding="utf-8") as f:
        src = f.read()
    assert ".fit(" not in src
    assert "GridSearch" not in src and "RandomizedSearch" not in src


@pytest.mark.parametrize("name", NAMES)
def test_thresholds_match_tuning(name):
    r = result(name)
    t = load(os.path.join(RESULTS, f"tuning_{name}.json"))["thresholds"]
    assert r["frozen_thresholds"]["t_screen"] == t["t_screen"]
    assert r["frozen_thresholds"]["t_high"] == t["t_high"]
    assert r["at_t_screen"]["threshold"] == t["t_screen"] and r["at_t_high"]["threshold"] == t["t_high"]


@pytest.mark.parametrize("name", NAMES)
def test_test_set_sizes(name):
    r = result(name)
    assert (r["n_test"], r["n_test_positives"]) == EXPECTED[name]
    cm = r["at_t_screen"]["confusion_matrix"]
    assert sum(cm.values()) == r["n_test"] and cm["tp"] + cm["fn"] == r["n_test_positives"]


def _walk(obj, path=""):
    if isinstance(obj, dict):
        if {"estimate", "ci_low", "ci_high"} <= set(obj):
            yield path, obj
        for k, v in obj.items():
            yield from _walk(v, f"{path}/{k}")


@pytest.mark.parametrize("name", NAMES)
def test_metric_ranges_and_cis(name):
    r = result(name)
    cis = [(p, c) for p, c in _walk(r) if "paired_difference" not in p]
    assert len(cis) >= 8
    for path, c in cis:
        assert c["ci_low"] <= c["estimate"] <= c["ci_high"], path
        assert 0 <= c["ci_low"] and c["ci_high"] <= 1, path
    for path, c in _walk(r):  # paired differences: only the CI must contain the estimate
        assert c["ci_low"] <= c["estimate"] <= c["ci_high"], path
    for key in ("at_t_screen", "at_t_high"):
        for m in ("specificity", "f1", "share_flagged"):
            assert 0 <= r[key][m] <= 1
    assert sum(b["share"] for b in r["bands"].values()) == pytest.approx(1.0)
    assert r["bootstrap"]["n_resamples"] == 2000 and r["bootstrap"]["random_state"] == 42
    assert r["threshold_free"]["ece_bins"] == (10 if name == "diabetes" else 5)


def test_summary_exists():
    with open(os.path.join(RESULTS, "test_evaluation_summary.md"), encoding="utf-8") as f:
        text = f.read()
    assert "Diabetes" in text and "CVD" in text


def test_lock_exists_and_matches():
    lock = load(os.path.join(RESULTS, "test_evaluation.lock"))
    for name in NAMES:
        for kind in ("base_pipeline", "calibrator"):
            fn = f"{name}_{kind}.pkl"
            assert lock["model_sha256"][fn] == HASHES[f"ml/scripts/results/final_models/{fn}"]
        assert lock["frozen_thresholds"][name]["t_screen"] == result(name)["frozen_thresholds"]["t_screen"]


def test_rerun_without_flag_refuses_and_changes_nothing():
    files = sorted(glob.glob(os.path.join(RESULTS, "**", "*"), recursive=True))
    files = [f for f in files if os.path.isfile(f) and "__pycache__" not in f]
    before = {f: sha(f) for f in files}
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    proc = subprocess.run([sys.executable, SCRIPT], cwd=ROOT, capture_output=True, text=True, env=env)
    assert proc.returncode != 0
    after_files = sorted(f for f in glob.glob(os.path.join(RESULTS, "**", "*"), recursive=True)
                         if os.path.isfile(f) and "__pycache__" not in f)
    assert after_files == files
    assert {f: sha(f) for f in after_files} == before


@pytest.mark.parametrize("rel", list(HASHES))
def test_frozen_inputs_unchanged(rel):
    assert sha(os.path.join(ROOT, rel)) == HASHES[rel]
