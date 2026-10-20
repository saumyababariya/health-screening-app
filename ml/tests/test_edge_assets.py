"""Drift detectors for the offline edge scorer (Task 8): assets, source hashes, golden vectors, Node tests."""
import hashlib
import json
import os
import shutil
import subprocess
import sys

import pytest

sys.dont_write_bytecode = True
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "backend"))
sys.path.insert(0, os.path.join(ROOT, "ml", "scripts"))

import export_edge_assets as exp  # noqa: E402
import make_edge_golden as gold  # noqa: E402

ASSET = os.path.join(ROOT, "edge", "assets", "edge_models.json")
GOLDEN = os.path.join(ROOT, "edge", "tests", "golden_screenings.json")
HINT = "re-run export_edge_assets.py and make_edge_golden.py (see docs/edge_scoring.md)"


def test_committed_asset_is_byte_identical_to_a_fresh_export():
    fresh = json.dumps(exp.build(), sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")
    with open(ASSET, "rb") as f:
        assert f.read() == fresh, f"edge_models.json is stale: {HINT}"


def test_recorded_source_hashes_match_current_artifacts():
    with open(ASSET, encoding="utf-8") as f:
        recorded = json.load(f)["sources"]
    assert set(recorded) == set(exp.SOURCE_FILES)
    for name, digest in recorded.items():
        with open(os.path.join(exp.DEFAULT_DIR, name), "rb") as f:
            assert hashlib.sha256(f.read()).hexdigest() == digest, f"{name} changed: {HINT}"


def test_golden_expected_values_match_current_python_predictor():
    with open(GOLDEN, encoding="utf-8") as f:
        cases = json.load(f)["cases"]
    assert len(cases) >= 400
    step = max(1, len(cases) // 50)
    sample = cases[::step][:50]
    assert len(sample) == 50
    for c in sample:
        assert gold.expected_for(c["input"]) == c["expect"], f"golden case {c['name']} drifted: {HINT}"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed; edge tests need Node >= 18")
def test_node_edge_tests_pass():
    r = subprocess.run(["node", "--test", "tests/*.test.js"], cwd=os.path.join(ROOT, "edge"),
                       capture_output=True, text=True, timeout=300, shell=False)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]
