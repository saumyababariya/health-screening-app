"""Tests for ml/scripts/error_analysis.py (error analysis of the frozen models)."""
import ast
import hashlib
import json
import os

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRIPT = os.path.join(ROOT, "ml", "scripts", "error_analysis.py")
RESULTS = os.path.join(ROOT, "ml", "scripts", "results")
NAMES = ["diabetes", "cvd"]

# SHA-256 recorded before Task 4b (frozen models, tuning and test-evaluation results, lock, data).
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
HASHES.update({
    "ml/scripts/results/test_evaluation.lock": "fc6ad39bd9e80b9c5ccd6856f4290bc5cbad5f684b6151a9d6b47973b89be019",
    "ml/scripts/results/test_evaluation_cvd.json": "32de7166e80fbedf6d606817b0a00a7700d1c5da022b53ced5a28a6fbd74053b",
    "ml/scripts/results/test_evaluation_diabetes.json": "828e770891d6d6a88731f7a9d5e76e3d4d2cc8aa44b1cc64068fefa9725db4c0",
    "ml/scripts/results/test_evaluation_summary.md": "2ad29a0688490fc8a6d1d884e39c87441723de2f1b8b2f35a65566956ccdd615",
})


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def load(name):
    with open(os.path.join(RESULTS, f"error_analysis_{name}.json")) as f:
        return json.load(f)


@pytest.mark.parametrize("rel", list(HASHES))
def test_frozen_files_unchanged(rel):
    assert sha(os.path.join(ROOT, rel)) == HASHES[rel]


def test_task4_outputs_and_lock_unchanged():
    with open(os.path.join(RESULTS, "test_evaluation.lock")) as f:
        lock = json.load(f)
    assert lock["reevaluation_count"] == 0  # the evaluation was not re-run
    for fn, h in lock["model_sha256"].items():
        assert sha(os.path.join(RESULTS, "final_models", fn)) == h


@pytest.mark.parametrize("name", NAMES)
def test_json_structure(name):
    r = load(name)
    assert r["oof_analysis"]["uses_test_data"] is False
    assert r["test_confirmation"]["uses_test_data"] is True
    for k in ("sanity_check", "error_analysis", "subgroups", "robustness", "train_serve_skew", "borderline"):
        assert k in r["oof_analysis"]
    for k in ("error_summary", "fn_vs_tp_at_t_screen", "subgroups", "agreement_with_oof"):
        assert k in r["test_confirmation"]
    tuning = json.load(open(os.path.join(RESULTS, f"tuning_{name}.json")))["thresholds"]
    assert r["frozen_thresholds"] == {"t_screen": tuning["t_screen"], "t_high": tuning["t_high"]}
    ea = r["oof_analysis"]["error_analysis"]
    assert ea["at_t_screen"]["threshold"] == tuning["t_screen"] and ea["at_t_high"]["threshold"] == tuning["t_high"]


@pytest.mark.parametrize("name", NAMES)
def test_oof_sanity_matches_tuning(name):
    s = load(name)["oof_analysis"]["sanity_check"]
    assert s["passed"]
    for k in ("oof_pr_auc_raw", "recall_at_t_screen"):
        assert abs(s[k]["this_run"] - s[k]["tuning_json"]) <= 0.02


@pytest.mark.parametrize("name", NAMES)
@pytest.mark.parametrize("section", ["oof_analysis", "test_confirmation"])
def test_subgroup_partitions_cover_dataset(name, section):
    r = load(name)
    sub = r[section]["subgroups"] if section == "test_confirmation" else r["oof_analysis"]["subgroups"]
    es = r[section]["error_summary"]["at_t_screen"] if section == "test_confirmation" else r["oof_analysis"]["error_analysis"]["at_t_screen"]
    total = es["tp"] + es["fp"] + es["fn"] + es["tn"]
    pos_total = es["tp"] + es["fn"]
    for part, groups in sub["partitions"].items():
        assert sum(g["n"] for g in groups.values()) == total, part
        assert sum(g["positives"] for g in groups.values()) == pos_total, part


def _cis(obj):
    if isinstance(obj, dict):
        if {"estimate", "ci_low", "ci_high"} <= set(obj):
            yield obj
        for v in obj.values():
            yield from _cis(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _cis(v)


@pytest.mark.parametrize("name", NAMES)
def test_bootstrap_cis_contain_estimate(name):
    cis = [c for c in _cis(load(name)) if c["ci_low"] is not None]
    assert len(cis) > 20
    for c in cis:
        assert c["ci_low"] - 1e-12 <= c["estimate"] <= c["ci_high"] + 1e-12


@pytest.mark.parametrize("name", NAMES)
def test_noise_scenarios(name):
    rob = load(name)["oof_analysis"]["robustness"]
    bc = [rob[s]["metrics"]["band_change"]["mean"] for s in ("control", "typical", "poor")]
    assert bc[0] == 0.0
    assert bc[0] <= bc[1] <= bc[2]
    assert rob["typical"]["n_draws"] == rob["poor"]["n_draws"] == 20


def test_cvd_only_sections():
    assert "4a_hypertension" in load("cvd")["oof_analysis"]["train_serve_skew"]
    assert "4b_diabetes_flag_toggle" in load("cvd")["oof_analysis"]["train_serve_skew"]


def test_test_split_read_only_inside_test_confirmation():
    with open(SCRIPT, encoding="utf-8") as f:
        tree = ast.parse(f.read())
    offenders = []
    for fn in [n for n in tree.body if isinstance(n, ast.FunctionDef)]:
        if fn.name == "test_confirmation":
            continue
        for node in ast.walk(fn):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and ("X_test" in node.value or "y_test" in node.value):
                offenders.append((fn.name, node.value))
            if isinstance(node, ast.Name) and node.id in ("X_test", "y_test"):
                offenders.append((fn.name, node.id))
    for node in tree.body:  # module level (including the docstring)
        if not isinstance(node, ast.FunctionDef):
            for sub in ast.walk(node):
                if isinstance(sub, ast.Constant) and isinstance(sub.value, str) and ("X_test" in sub.value or "y_test" in sub.value):
                    offenders.append(("<module>", sub.value))
    assert offenders == []
    names = [n.name for n in tree.body if isinstance(n, ast.FunctionDef)]
    assert "test_confirmation" in names


def test_figures_exist_if_matplotlib():
    pytest.importorskip("matplotlib")
    for name in NAMES:
        for fig in ("subgroup_recall", "subgroup_calibration_gap", "noise_band_change", "fn_vs_tp"):
            assert os.path.exists(os.path.join(RESULTS, "figures", f"error_{name}_{fig}.png"))


def test_summary_md():
    with open(os.path.join(RESULTS, "error_analysis_summary.md"), encoding="utf-8") as f:
        text = f.read()
    assert "Diabetes" in text and "CVD" in text and "Limitations" in text and "HbA1c" in text
