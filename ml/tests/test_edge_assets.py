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
        actual = gold.expected_for(c["input"])
        expected = c["expect"]
        if actual == expected:
            continue
        if "error" in expected:
            assert actual == expected, f"golden case {c['name']} error mismatch: {HINT}"
            continue

        # Exact comparisons for categorical results, risk bands, card mappings, and metadata
        assert actual.get("cards") == expected.get("cards"), f"golden case {c['name']} cards mismatch: {HINT}"
        assert actual.get("meta") == expected.get("meta"), f"golden case {c['name']} meta mismatch: {HINT}"

        actual_raw = actual.get("raw", {})
        expected_raw = expected.get("raw", {})
        assert actual_raw.get("diabetesBand") == expected_raw.get("diabetesBand"), f"golden case {c['name']} diabetesBand mismatch: {HINT}"
        assert actual_raw.get("cvdBand") == expected_raw.get("cvdBand"), f"golden case {c['name']} cvdBand mismatch: {HINT}"

        # Floating-point comparisons with tight numerical tolerance for float64 precision differences
        assert actual_raw.get("diabetes") == pytest.approx(expected_raw.get("diabetes"), abs=1e-6, rel=1e-6), (
            f"golden case {c['name']} diabetes probability drifted: {HINT}"
        )
        assert actual_raw.get("cvd") == pytest.approx(expected_raw.get("cvd"), abs=1e-6, rel=1e-6), (
            f"golden case {c['name']} cvd probability drifted: {HINT}"
        )


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed; edge tests need Node >= 18")
def test_node_edge_tests_pass():
    r = subprocess.run(["node", "--test", "tests/*.test.js"], cwd=os.path.join(ROOT, "edge"),
                       capture_output=True, text=True, timeout=300, shell=False)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]


def test_frontend_edge_copies_match_canonical_source():
    """Verify that frontend/src/edge/ files match canonical edge/ sources exactly."""
    files = [
        ("edge/src/adapter.js", "frontend/src/edge/adapter.js"),
        ("edge/src/errors.js", "frontend/src/edge/errors.js"),
        ("edge/src/index.js", "frontend/src/edge/index.js"),
        ("edge/src/models.js", "frontend/src/edge/models.js"),
        ("edge/src/pyfmt.js", "frontend/src/edge/pyfmt.js"),
        ("edge/src/scorer.js", "frontend/src/edge/scorer.js"),
        ("edge/assets/edge_models.json", "frontend/src/edge/edge_models.json"),
    ]
    for canon_rel, fe_rel in files:
        canon_path = os.path.join(ROOT, canon_rel)
        fe_path = os.path.join(ROOT, fe_rel)
        assert os.path.exists(canon_path), f"Canonical source missing: {canon_rel}"
        assert os.path.exists(fe_path), f"Frontend edge copy missing: {fe_rel}"
        with open(canon_path, "rb") as fc, open(fe_path, "rb") as ff:
            assert fc.read() == ff.read(), (
                f"{fe_rel} has drifted from canonical {canon_rel}. Run 'npm run sync:edge' in frontend/"
            )
