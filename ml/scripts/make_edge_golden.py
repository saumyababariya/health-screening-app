r"""
Golden test vectors for the offline JavaScript scorer (Task 8).  Output: edge/tests/golden_screenings.json

Expected values come from the REAL Python chain: screening_to_intake -> HealthScreeningPredictor.predict ->
build_result_cards (never computed in JS). Deterministic: fixed seed, sorted keys.

Run from the repo root with the backend interpreter:
    E:/semextra/ASHA/venv-backend/Scripts/python.exe ml/scripts/make_edge_golden.py
"""
import json
import os
import random
import sys

sys.dont_write_bytecode = True
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "backend"))

import joblib  # noqa: E402

from app.ml.predictor import HealthScreeningPredictor  # noqa: E402
from app.routers.predict import build_result_cards  # noqa: E402
from app.services.screening_adapter import (  # noqa: E402
    InvalidValuesError, MissingFieldsError, NotEligibleError, screening_to_intake)

sys.path.insert(0, os.path.join(ROOT, "ml", "scripts"))
from demo_scenarios import SCENARIOS  # noqa: E402

OUT = os.path.join(ROOT, "edge", "tests", "golden_screenings.json")
SPLITS = os.path.join(ROOT, "ml", "data", "splits")
SEED = 20261015
N_SAMPLED = 320
N_NEAR = 6  # records kept on each side of each threshold, per disease

_predictor = None


def predictor():
    global _predictor
    if _predictor is None:
        _predictor = HealthScreeningPredictor()
        _predictor.load_artifacts()
    return _predictor


def expected_for(screening):
    """Real chain. Returns the case's 'expect' block (ok) or an error block."""
    try:
        intake, report = screening_to_intake(screening)
    except NotEligibleError:
        return {"error": {"code": "not_eligible_age", "fields": []}}
    except MissingFieldsError as e:
        return {"error": {"code": "missing_fields", "fields": e.fields}}
    except InvalidValuesError as e:
        return {"error": {"code": "invalid_values", "fields": e.fields}}
    raw = predictor().predict(intake, generate_shap=False)
    cards = build_result_cards(intake, raw)
    meta = {"estimatedFields": report.estimated_fields, "assumptions": report.assumptions,
            "warnings": report.warnings, "reportedHistory": report.reported_history,
            "modelVersion": predictor().diabetes_model.meta["model_version"]}
    return {"cards": cards, "meta": meta,
            "raw": {"diabetes": raw["diabetes"]["model_probability"], "cvd": raw["cvd"]["model_probability"],
                    "diabetesBand": raw["diabetes"]["risk_band"], "cvdBand": raw["cvd"]["risk_band"]}}


# --- screening-form records ------------------------------------------------------------------

def _yn(rng, flag):
    """yes/no in a random style (strings with case/space variants, or booleans)."""
    style = rng.choice(["lower", "title", "padded", "bool"])
    if style == "bool":
        return bool(flag)
    s = "yes" if flag else "no"
    return {"lower": s, "title": s.title(), "padded": f"  {s.upper()} "}[style]


def _gender(rng, g):
    return rng.choice([g.lower(), g.upper(), g.title(), f" {g.lower()} "])


def _opt(rng, rec, key, value, p_present=0.6):
    """Add an optional field with probability p; else drop it or set it to None."""
    r = rng.random()
    if r < p_present:
        rec[key] = value
    elif r < p_present + 0.2:
        rec[key] = None


def _finish(rng, rec, bmi, height_weight):
    """bmi present, or only height/weight, or both; exercises the BMI computation."""
    mode = rng.choice(["bmi", "bmi", "both", "hw"])
    if mode in ("bmi", "both"):
        rec["bmi"] = bmi
    if mode in ("both", "hw"):
        h, w = height_weight
        rec["height"], rec["weight"] = h, w
        if mode == "hw":
            rec["bmi"] = rng.choice([None, ""])
    # reported history
    rec["prev_diabetes"] = rng.choice([None, "no", "no", "yes"])
    rec["prev_hypertension"] = rng.choice([None, "no", "no", "yes"])
    return rec


def _hw_for_bmi(rng, bmi):
    h = rng.randint(140, 190)
    return h, round(bmi * (h / 100.0) ** 2, 1)


def from_diabetes_row(rng, row):
    s = row["smoking_history"]  # 'ever' / 'not current' do not exist on the screening form
    smoking = {"ever": "current", "not current": "former"}.get(s, s)
    if smoking == "No Info":
        smoking = rng.choice(["no_info", "No Info", None])
    rec = {
        "gender": _gender(rng, row["gender"]), "age": int(row["age"]),
        "smoking_history": smoking,
        "on_bp_medication": rng.choice([None, _yn(rng, 0)]), "prev_cvd": _yn(rng, row["heart_disease"]),
        "systolic_bp": rng.choice([150.0, 155.0, 162.0]) if row["hypertension"] else rng.choice([110.0, 120.0, 128.0]),
        "diastolic_bp": rng.choice([95.0, 98.0, 100.0]) if row["hypertension"] else rng.choice([70.0, 76.0, 82.0]),
        "blood_glucose": float(row["blood_glucose_level"]),
    }
    if rec["smoking_history"] is not None and rng.random() < 0.3:
        rec["smoking_history"] = rec["smoking_history"].upper()
    _opt(rng, rec, "heart_rate", float(rng.randint(55, 100)))
    if rec["smoking_history"] and str(rec["smoking_history"]).lower() == "current":
        _opt(rng, rec, "cigarettes_per_day", float(rng.randint(1, 40)))
    return _finish(rng, rec, float(row["bmi"]), _hw_for_bmi(rng, float(row["bmi"])))


def from_cvd_row(rng, row):
    rec = {
        "gender": _gender(rng, "Male" if row["sex"] == 1 else "Female"), "age": int(row["age"]),
        "smoking_history": "current" if row["currentSmoker"] else rng.choice(["never", "former", "Never"]),
        "on_bp_medication": _yn(rng, row["BPMeds"]), "prev_cvd": _yn(rng, 0),
        "systolic_bp": float(row["sysBP"]), "diastolic_bp": float(row["diaBP"]),
        "blood_glucose": float(row["glucose"]),
    }
    _opt(rng, rec, "heart_rate", float(row["heartRate"]), 0.8)
    if row["currentSmoker"]:
        _opt(rng, rec, "cigarettes_per_day", float(row["cigsPerDay"]), 0.7)
    elif rng.random() < 0.1:
        rec["cigarettes_per_day"] = 10.0  # ignored, must warn
    return _finish(rng, rec, float(row["BMI"]), _hw_for_bmi(rng, float(row["BMI"])))


def from_scenario(profile):
    return {
        "gender": profile["gender"], "age": profile["age"], "smoking_history": profile["smoking_history"],
        "on_bp_medication": "yes" if profile["BPMeds"] else "no", "prev_cvd": "yes" if profile["heart_disease"] else "no",
        "systolic_bp": profile["sysBP"], "diastolic_bp": profile["diaBP"], "blood_glucose": profile["blood_glucose_level"],
        "bmi": profile["bmi"], "heart_rate": profile["heartRate"],
        **({"cigarettes_per_day": profile["cigsPerDay"]} if "cigsPerDay" in profile else {}),
    }


def base(**over):
    rec = {"gender": "Female", "age": 45, "smoking_history": "never", "on_bp_medication": "no", "prev_cvd": "no",
           "systolic_bp": 120.0, "diastolic_bp": 80.0, "blood_glucose": 100.0, "bmi": 24.0}
    rec.update(over)
    return rec


def main():
    rng = random.Random(SEED)
    cases = []

    def add(kind, name, rec):
        cases.append({"kind": kind, "name": name, "input": rec, "expect": expected_for(rec)})

    # 1. demo scenarios
    for name, profile in SCENARIOS:
        add("demo", name, from_scenario(profile))

    # 2. sampled from the TRAINING split
    dsplit = joblib.load(os.path.join(SPLITS, "diabetes_split.pkl"))["X_train"]
    csplit = joblib.load(os.path.join(SPLITS, "cvd_split.pkl"))["X_train"]

    def diab_record(row):
        d = row.to_dict()
        for f in ("gender", "smoking_history"):
            levels = [c.split(f + "_", 1)[1] for c in dsplit.columns if c.startswith(f + "_")]
            d[f] = next(l for l in levels if row[f"{f}_{l}"] == 1)
        return d

    n_d = int(N_SAMPLED * 0.62)
    for i in rng.sample(range(len(dsplit)), n_d):
        add("train_diabetes", f"diabetes_train_row_{i}", from_diabetes_row(rng, diab_record(dsplit.iloc[i])))
    for i in rng.sample(range(len(csplit)), N_SAMPLED - n_d):
        add("train_cvd", f"cvd_train_row_{i}", from_cvd_row(rng, csplit.iloc[i].to_dict()))

    # 3. boundaries
    for age in (17, 18, 31, 32, 70, 71, 80, 81):
        add("boundary_age", f"age_{age}", base(age=age))
    add("boundary_age", "age_17_9", base(age=17.9))
    add("boundary_age", "age_18_03125_tie_format", base(age=18.03125))
    add("boundary_age", "age_70_5", base(age=70.5))
    add("boundary_age", "age_str", base(age=" 55 "))
    for sbp, dbp in ((140, 90), (139, 89), (140, 89), (139, 90), (50, 30), (260, 180)):
        add("boundary_bp", f"bp_{sbp}_{dbp}", base(systolic_bp=float(sbp), diastolic_bp=float(dbp)))
    add("boundary_bp", "bp_float_139_9", base(systolic_bp=139.9, diastolic_bp=89.5))
    for g in (40, 600, 39.9, 600.1, 70, 126, 200, 400):
        add("boundary_glucose", f"glucose_{g}", base(blood_glucose=float(g)))

    # probability just below / above each threshold, searched in the training data
    p = predictor()
    near = {}
    for kind, frame, conv in (("diabetes", dsplit, None), ("cvd", csplit, None)):
        model = p.diabetes_model if kind == "diabetes" else p.cvd_model
        scored = []
        for i in range(0, len(frame), 1 if kind == "cvd" else 7):  # every 7th diabetes row keeps this fast
            row = frame.iloc[i]
            rec = from_diabetes_row(random.Random(i), diab_record(row)) if kind == "diabetes" \
                else from_cvd_row(random.Random(i), row.to_dict())
            try:
                intake, _ = screening_to_intake(rec)
            except Exception:
                continue
            raw = p.predict(intake, generate_shap=False)
            scored.append((raw[kind]["model_probability"], i, rec))
        for tname, t in (("t_screen", model.t_screen), ("t_high", model.t_high)):
            below = sorted((s for s in scored if s[0] < t), key=lambda s: t - s[0])[:N_NEAR]
            above = sorted((s for s in scored if s[0] >= t), key=lambda s: s[0] - t)[:N_NEAR]
            near[(kind, tname)] = (below, above)
    for (kind, tname), (below, above) in near.items():
        for side, items in (("below", below), ("above", above)):
            for prob, i, rec in items:
                add(f"near_{kind}_{tname}", f"{kind}_{tname}_{side}_row_{i}", rec)

    # 4. errors
    err = [
        ("under_18", base(age=12)), ("age_negative", base(age=-3)),
        ("missing_age", {k: v for k, v in base().items() if k != "age"}),
        ("missing_many", {"age": 40}),
        ("missing_bmi", {k: v for k, v in base().items() if k != "bmi"}),
        ("missing_bmi_zero_height", base(bmi=None, height=0, weight=70)),
        ("blank_gender", base(gender="  ")), ("bad_smoking", base(smoking_history="sometimes")),
        ("bad_yesno", base(on_bp_medication="maybe")), ("bad_yesno_number", base(prev_cvd=1)),
        ("nonnumeric_bp", base(systolic_bp="abc")), ("nonnumeric_age", base(age="forty")),
        ("sbp_too_high", base(systolic_bp=300.0)), ("dbp_too_low", base(diastolic_bp=10.0)),
        ("glucose_too_high", base(blood_glucose=700.0)), ("bmi_too_low", base(bmi=5.0)),
        ("hr_too_low", base(heart_rate=10.0)), ("age_too_high", base(age=130)),
        ("cigs_too_high", base(smoking_history="current", cigarettes_per_day=500.0)),
        ("cigs_nan_current", base(smoking_history="current", cigarettes_per_day="nan")),
        ("bp_inf", base(systolic_bp="inf")),
        ("bmi_invalid_with_hw", base(bmi="x", height=170, weight=70)),
        ("bmi_invalid_hw_invalid", base(bmi="x", height="y", weight=70)),
        ("several_invalid", base(systolic_bp=1.0, blood_glucose=9999.0, heart_rate=500.0)),
        ("bmi_from_hw_too_low", base(bmi=None, height=250, weight=40)),
    ]
    for name, rec in err:
        add("error", name, rec)

    # 5. adapter odds and ends (all valid)
    add("adapter", "bmi_from_height_weight", base(bmi=None, height=165, weight=72.5))
    add("adapter", "bmi_from_hw_tie", base(bmi=None, height=200, weight=80.1))
    add("adapter", "bmi_empty_string", base(bmi="", height=170, weight=70))
    add("adapter", "numeric_strings", base(systolic_bp="132", diastolic_bp="84.5", blood_glucose=" 110 ", age="50"))
    add("adapter", "smoking_missing", base(smoking_history=None))
    add("adapter", "smoking_no_info", base(smoking_history="No Info"))
    add("adapter", "gender_other", base(gender="non-binary"))
    add("adapter", "current_no_cigs", base(smoking_history="current"))
    add("adapter", "current_with_cigs", base(smoking_history="current", cigarettes_per_day=12))
    add("adapter", "never_with_cigs", base(cigarettes_per_day=15))
    add("adapter", "bp_meds_missing", {k: v for k, v in base().items() if k not in ("on_bp_medication", "prev_cvd")})
    add("adapter", "all_history_yes", base(prev_cvd="yes", on_bp_medication="yes", prev_diabetes="yes", prev_hypertension="yes"))
    add("adapter", "history_bool", base(prev_cvd=True, on_bp_medication=False, prev_diabetes=True))
    add("adapter", "age_20_young_old_mix", base(age=20.5, heart_rate=99))

    # Python round(x, 1) vectors: exact ties (n/4), values next to them, and random values
    rr = random.Random(SEED + 1)
    xs = [n / 4 for n in range(0, 401)] + [n / 4 + d for n in range(1, 400, 2) for d in (1e-9, -1e-9)]
    xs += [rr.uniform(0, 100) for _ in range(2000)] + [rr.random() * 100 for _ in range(500)]
    rounding = [[x, round(x, 1)] for x in xs]

    doc = {"rounding": rounding, "note": "Expected values from the real Python adapter + predictor + build_result_cards. "
                   "Regenerate with ml/scripts/make_edge_golden.py.", "seed": SEED, "cases": cases}
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    kinds = {}
    for c in cases:
        k = c["kind"] if not c["kind"].startswith("near_") else "near_threshold"
        kinds[k] = kinds.get(k, 0) + 1
    print(f"wrote {OUT}: {len(cases)} cases, {os.path.getsize(OUT):,} bytes")
    print(json.dumps(kinds, indent=1))


if __name__ == "__main__":
    main()
