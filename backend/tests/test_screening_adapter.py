"""
Task 7: screening -> model-input adapter. Made-up screenings only.
"""
import copy
import json
import os
from types import SimpleNamespace

import pytest

from app.ml.predictor import HealthScreeningPredictor
from app.models import Screening
from app.schemas.features import ClinicalIntake
from app.schemas.screening import ScreeningBase, ScreeningCreate
from app.services import screening_adapter as sa
from app.services.screening_adapter import (
    InvalidValuesError, MissingFieldsError, NotEligibleError, screening_to_intake)

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO_JSON = os.path.join(HERE, "..", "..", "ml", "scripts", "results", "demo_scenarios.json")


def scr(**over):
    base = dict(age=45, gender="female", smoking_history="never", systolic_bp=125.0, diastolic_bp=82.0,
                blood_glucose=95.0, bmi=24.5, height=160.0, weight=63.0, on_bp_medication="no", prev_cvd="no")
    base.update(over)
    return SimpleNamespace(**base)


def names(report):
    return [e["field"] for e in report.estimated_fields]


# ---- mappings ---------------------------------------------------------------------------------

@pytest.mark.parametrize("raw,expected", [("female", "Female"), (" Female ", "Female"), ("FEMALE", "Female"),
                                          ("male", "Male"), ("  MALE", "Male"), ("other", "Other"),
                                          ("Non-binary", "Other")])
def test_gender(raw, expected):
    intake, _ = screening_to_intake(scr(gender=raw))
    assert intake["gender"] == expected
    assert intake["sex"] == (1 if expected == "Male" else 0)


@pytest.mark.parametrize("raw,expected,assumed", [
    ("never", "never", False), (" Never ", "never", False), ("FORMER", "former", False),
    ("current", "current", False), ("no_info", "No Info", False), ("No Info", "No Info", False),
    (" NO_INFO ", "No Info", False), (None, "No Info", True), ("", "No Info", True)])
def test_smoking_history(raw, expected, assumed):
    intake, rep = screening_to_intake(scr(smoking_history=raw))
    assert intake["smoking_history"] == expected
    assert intake["currentSmoker"] == (1 if expected == "current" else 0)
    assert any("smoking_history" in a for a in rep.assumptions) == assumed


@pytest.mark.parametrize("field,key", [("on_bp_medication", "BPMeds"), ("prev_cvd", "heart_disease")])
@pytest.mark.parametrize("raw,expected,assumed", [("yes", 1, False), (" YES ", 1, False), ("no", 0, False),
                                                  ("No", 0, False), (True, 1, False), (False, 0, False),
                                                  (None, 0, True)])
def test_yes_no(field, key, raw, expected, assumed):
    intake, rep = screening_to_intake(scr(**{field: raw}))
    assert intake[key] == expected
    assert any(field in a for a in rep.assumptions) == assumed


def test_simple_numeric_mappings():
    intake, rep = screening_to_intake(scr(age=61, systolic_bp=150.0, diastolic_bp=95.0, blood_glucose=180.0, bmi=31.2))
    assert (intake["age"], intake["sysBP"], intake["diaBP"]) == (61, 150.0, 95.0)
    assert intake["blood_glucose_level"] == intake["glucose"] == 180.0
    assert intake["bmi"] == intake["BMI"] == 31.2


def test_bmi_provided_is_used_and_not_reported():
    intake, rep = screening_to_intake(scr(bmi=24.5, height=100.0, weight=100.0))
    assert intake["bmi"] == 24.5 and "bmi_computed" not in names(rep)


def test_bmi_computed_from_height_weight_and_reported():
    intake, rep = screening_to_intake(scr(bmi=None, height=160.0, weight=65.0))
    assert intake["bmi"] == 25.4
    e = [x for x in rep.estimated_fields if x["field"] == "bmi_computed"]
    assert len(e) == 1 and e[0]["value"] == 25.4 and e[0]["reason"]


@pytest.mark.parametrize("h,w", [(None, None), (160.0, None), (None, 65.0), (0, 65.0), (160.0, 0)])
def test_bmi_missing_when_not_computable(h, w):
    with pytest.raises(MissingFieldsError) as e:
        screening_to_intake(scr(bmi=None, height=h, weight=w))
    assert e.value.fields == ["bmi"]


def test_intake_validates_and_has_no_derived_labels():
    intake, _ = screening_to_intake(scr())
    ClinicalIntake(**intake)  # must validate
    assert not {"hypertension", "prevalentHyp", "diabetes"} & set(intake)


def test_accepts_orm_row_pydantic_and_dict():
    fields = dict(age=45, gender="female", smoking_history="never", systolic_bp=125.0, diastolic_bp=82.0,
                  blood_glucose=95.0, bmi=24.5, height=160.0, weight=63.0, on_bp_medication="no", prev_cvd="no")
    ref, _ = screening_to_intake(scr())
    orm = Screening(**fields, alcohol_use="never", physical_activity="low", family_history_diabetes="no",
                    family_history_hypertension="no", family_history_heart_disease="no", prev_diabetes="no",
                    prev_hypertension="no")
    pyd = ScreeningCreate(patient_id="P-1", alcohol_use="never", physical_activity="low",
                          family_history_diabetes="no", family_history_hypertension="no",
                          family_history_heart_disease="no", prev_diabetes="no", prev_hypertension="no", **fields)
    for obj in (orm, pyd, dict(fields)):
        assert screening_to_intake(obj)[0] == ref


# ---- fallbacks --------------------------------------------------------------------------------

def test_heart_rate_fallback_reported():
    intake, rep = screening_to_intake(scr())
    assert intake["heartRate"] == sa.DEFAULT_HEART_RATE_BPM == 75.0
    e = [x for x in rep.estimated_fields if x["field"] == "heart_rate"]
    assert len(e) == 1 and e[0]["value"] == 75.0


def test_heart_rate_provided_used_and_not_reported():
    intake, rep = screening_to_intake(scr(heart_rate=92))
    assert intake["heartRate"] == 92.0 and "heart_rate" not in names(rep)


def test_cigarettes_current_smoker_fallback_reported():
    intake, rep = screening_to_intake(scr(smoking_history="current"))
    assert intake["cigsPerDay"] == sa.DEFAULT_CIGS_PER_DAY_CURRENT_SMOKER == 20.0
    assert "cigarettes_per_day" in names(rep)


def test_cigarettes_provided_used_and_not_reported():
    intake, rep = screening_to_intake(scr(smoking_history="current", cigarettes_per_day=7))
    assert intake["cigsPerDay"] == 7.0 and "cigarettes_per_day" not in names(rep)


@pytest.mark.parametrize("s", ["never", "former", "no_info", None])
def test_cigarettes_non_current_is_zero_and_not_an_estimate(s):
    intake, rep = screening_to_intake(scr(smoking_history=s))
    assert intake["cigsPerDay"] == 0.0 and intake["currentSmoker"] == 0
    assert "cigarettes_per_day" not in names(rep)
    assert not any(w.startswith("cigarettes") for w in rep.warnings)


def test_cigarettes_given_for_non_smoker_is_ignored_with_warning():
    intake, rep = screening_to_intake(scr(smoking_history="never", cigarettes_per_day=10))
    assert intake["cigsPerDay"] == 0.0
    assert any(w.startswith("cigarettes_per_day_ignored") for w in rep.warnings)


# ---- age --------------------------------------------------------------------------------------

@pytest.mark.parametrize("age", [0, 1, 17, 17.9])
def test_under_18_not_eligible(age):
    with pytest.raises(NotEligibleError):
        screening_to_intake(scr(age=age))


def test_age_18_passes():
    intake, _ = screening_to_intake(scr(age=18))
    assert intake["age"] == 18


@pytest.mark.parametrize("age,models", [(18, ["cvd"]), (31, ["cvd"]), (32, []), (45, []), (70, []),
                                        (71, ["cvd"]), (80, ["cvd"]), (81, ["diabetes", "cvd"])])
def test_age_outside_training_range_warns_but_predicts(age, models):
    intake, rep = screening_to_intake(scr(age=age))
    assert intake["age"] == age
    w = [x for x in rep.warnings if x.startswith("age_outside_training_range")]
    assert len(w) == len(models)
    for m in models:
        assert any(m in x for x in w)


# ---- errors, mutation -------------------------------------------------------------------------

def test_several_missing_fields_reported_together():
    with pytest.raises(MissingFieldsError) as e:
        screening_to_intake(scr(age=None, gender=None, systolic_bp=None, diastolic_bp=None,
                                blood_glucose=None, bmi=None, height=None, weight=None))
    assert set(e.value.fields) == {"age", "gender", "systolic_bp", "diastolic_bp", "blood_glucose", "bmi"}
    assert len(e.value.fields) == 6


@pytest.mark.parametrize("over,field", [
    (dict(smoking_history="pipe"), "smoking_history"),
    (dict(on_bp_medication="maybe"), "on_bp_medication"),
    (dict(systolic_bp="abc"), "systolic_bp"),
    (dict(systolic_bp=500.0), "systolic_bp"),
    (dict(diastolic_bp=10.0), "diastolic_bp"),
    (dict(blood_glucose=5.0), "blood_glucose"),
    (dict(bmi=3.0), "bmi"),
    (dict(heart_rate=500), "heart_rate"),
    (dict(smoking_history="current", cigarettes_per_day=500), "cigarettes_per_day"),
])
def test_invalid_values(over, field):
    with pytest.raises(InvalidValuesError) as e:
        screening_to_intake(scr(**over))
    assert field in e.value.fields


@pytest.mark.parametrize("make", [lambda: scr(smoking_history="current"),
                                  lambda: dict(vars(scr(bmi=None, smoking_history=None, on_bp_medication=None)))])
def test_input_not_mutated(make):
    obj = make()
    before = copy.deepcopy(obj)
    screening_to_intake(obj)
    assert obj == before


# ---- contract with Saumya's schema ------------------------------------------------------------

def test_every_field_the_adapter_reads_exists_on_her_screening_model_and_schema():
    model_cols = set(Screening.__table__.columns.keys())
    schema_fields = set(ScreeningBase.model_fields)
    gone = [f for f in sa.REQUIRED_SCREENING_FIELDS if f not in model_cols]
    assert not gone, (f"screening_adapter reads {gone}, which are no longer columns on models.Screening. "
                      f"Update REQUIRED_SCREENING_FIELDS and the mapping in services/screening_adapter.py "
                      f"and docs/integration_field_mapping.md.")
    gone = [f for f in sa.REQUIRED_SCREENING_FIELDS if f not in schema_fields]
    assert not gone, f"screening_adapter reads {gone}, which are no longer in schemas.screening.ScreeningBase."


def test_optional_fields_are_read_by_the_adapter():
    # when they are added to her model, the adapter picks them up with no change
    assert sa.OPTIONAL_SCREENING_FIELDS == ["heart_rate", "cigarettes_per_day"]


# ---- parity with the Task 6 demo scenarios ----------------------------------------------------

def _her_names(p):
    """A Task 6 demo profile (model-side names) expressed with the screening form's field names."""
    return SimpleNamespace(
        age=p["age"], gender=p["gender"].lower(), smoking_history=p["smoking_history"],
        systolic_bp=p["sysBP"], diastolic_bp=p["diaBP"], blood_glucose=p["blood_glucose_level"], bmi=p["bmi"],
        height=None, weight=None, on_bp_medication="yes" if p["BPMeds"] else "no",
        prev_cvd="yes" if p["heart_disease"] else "no",
        heart_rate=p["heartRate"], cigarettes_per_day=p.get("cigsPerDay"))


def test_parity_with_task6_demo_scenarios():
    with open(DEMO_JSON, encoding="utf-8") as f:
        scenarios = json.load(f)["scenarios"]
    assert len(scenarios) == 8
    predictor = HealthScreeningPredictor()
    predictor.load_artifacts()
    for sc in scenarios:
        intake, rep = screening_to_intake(_her_names(sc["inputs"]))
        assert rep.estimated_fields == [], sc["scenario"]
        got = predictor.predict(intake)
        want = predictor.predict(ClinicalIntake(**sc["inputs"]).to_raw_dict())  # the Task 6 path
        for key in ("diabetes", "cvd"):
            assert got[key]["risk_band"] == want[key]["risk_band"] == sc[key]["band"], sc["scenario"]
            assert abs(got[key]["model_probability"] - want[key]["model_probability"]) <= 1e-9
            assert round(got[key]["model_probability"] * 100, 1) == sc[key]["probability_pct"]
        assert got["derived_inputs"] == want["derived_inputs"]
        assert got["derived_inputs"]["diabetes_flag_for_cvd"] == sc["derived_diabetes_flag_for_cvd"]


# ---- reported history (Task 7b) ---------------------------------------------------------------

HISTORY = [("prev_diabetes", "diabetes", "reported_prior_diabetes"),
           ("prev_hypertension", "hypertension", "reported_prior_hypertension"),
           ("prev_cvd", "cvd", "reported_prior_cvd"),
           ("on_bp_medication", "onBpMedication", "on_bp_medication")]


@pytest.mark.parametrize("src,key,code", HISTORY)
@pytest.mark.parametrize("raw,on", [("yes", True), (" YES ", True), (True, True), ("no", False), ("No", False),
                                    (False, False), (None, False)])
def test_reported_history_flags(src, key, code, raw, on):
    _, rep = screening_to_intake(scr(**{src: raw}))
    expected = {"diabetes": False, "hypertension": False, "cvd": False, "onBpMedication": False}
    expected[key] = on
    assert rep.reported_history == expected
    assert (code in rep.warnings) == on


@pytest.mark.parametrize("src", ["prev_diabetes", "prev_hypertension"])
def test_null_history_has_no_assumption_entry(src):
    _, rep = screening_to_intake(scr(**{src: None}))
    assert not any(src in a for a in rep.assumptions)


@pytest.mark.parametrize("src", [h[0] for h in HISTORY])
def test_invalid_history_text(src):
    with pytest.raises(InvalidValuesError) as e:
        screening_to_intake(scr(**{src: "maybe"}))
    assert src in e.value.fields


def test_history_never_changes_model_inputs():
    plain, _ = screening_to_intake(scr(prev_diabetes="no", prev_hypertension="no", prev_cvd="no", on_bp_medication="no"))
    flagged, rep = screening_to_intake(scr(prev_diabetes="yes", prev_hypertension="yes", prev_cvd="yes",
                                           on_bp_medication="yes"))
    assert {k: v for k, v in plain.items() if k not in ("BPMeds", "heart_disease")} == \
           {k: v for k, v in flagged.items() if k not in ("BPMeds", "heart_disease")}
    assert flagged["BPMeds"] == 1 and flagged["heart_disease"] == 1  # unchanged Task 7 behaviour
    assert set(rep.warnings) == {h[2] for h in HISTORY}


def test_prev_diabetes_and_hypertension_do_not_reach_predictions():
    predictor = HealthScreeningPredictor()
    a, _ = screening_to_intake(scr(prev_diabetes="no", prev_hypertension="no"))
    b, _ = screening_to_intake(scr(prev_diabetes="yes", prev_hypertension="yes"))
    assert a == b
    assert predictor.predict(a, generate_shap=True) == predictor.predict(b, generate_shap=True)
