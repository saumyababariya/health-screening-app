"""
Screening adapter (Task 7)
==========================
Converts a stored screening (ORM row, Pydantic object, dict or SimpleNamespace) into the
ClinicalIntake dict that HealthScreeningPredictor.predict() expects, and reports every estimate and
assumption made on the way. Field mapping and fallbacks: docs/integration_field_mapping.md.

The adapter never sets the hypertension label or the diabetes flag that feeds the CVD model:
the predictor derives those. It only reads the input object, it never modifies it.
"""
from collections.abc import Mapping
from dataclasses import dataclass, field

from pydantic import ValidationError

from app.schemas.features import ClinicalIntake

MIN_ADULT_AGE = 18

# Provenance: computed once from the TRAINING splits (ml/data/splits/*_split.pkl, X_train), 2026-10:
#   diabetes X_train (66,207 rows): age 18-80
#   cvd X_train (3,392 rows): age 32-70, median heartRate 75.0,
#   median cigsPerDay among current smokers (currentSmoker == 1, 1,669 rows) 20.0
# The v2 meta JSON files do not store feature ranges, hence the constants.
TRAIN_AGE_RANGE = {"diabetes": (18, 80), "cvd": (32, 70)}
DEFAULT_HEART_RATE_BPM = 75.0
DEFAULT_CIGS_PER_DAY_CURRENT_SMOKER = 20.0

# Attribute names read from the screening. REQUIRED must exist on her Screening model/schema
# (checked by a contract test); OPTIONAL ones do not exist yet (read with default None).
REQUIRED_SCREENING_FIELDS = ["age", "gender", "smoking_history", "systolic_bp", "diastolic_bp",
                             "blood_glucose", "bmi", "height", "weight", "on_bp_medication", "prev_cvd"]
OPTIONAL_SCREENING_FIELDS = ["heart_rate", "cigarettes_per_day"]

# Intake field name -> screening field name (for readable error messages)
_INTAKE_TO_SCREENING = {"age": "age", "sysBP": "systolic_bp", "diaBP": "diastolic_bp",
                        "blood_glucose_level": "blood_glucose", "bmi": "bmi", "glucose": "blood_glucose",
                        "BMI": "bmi", "heart_disease": "prev_cvd", "BPMeds": "on_bp_medication",
                        "heartRate": "heart_rate", "cigsPerDay": "cigarettes_per_day",
                        "gender": "gender", "smoking_history": "smoking_history"}


class NotEligibleError(Exception):
    """Patient is under 18: the models were trained on adults only."""


class MissingFieldsError(Exception):
    def __init__(self, fields):
        self.fields = list(fields)
        super().__init__(f"Missing required fields: {', '.join(self.fields)}")


class InvalidValuesError(Exception):
    def __init__(self, fields, messages):
        self.fields = list(fields)
        self.messages = list(messages)
        super().__init__("Invalid values: " + "; ".join(self.messages))


@dataclass
class AdapterReport:
    estimated_fields: list = field(default_factory=list)  # [{"field", "value", "reason"}]
    assumptions: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    # Patient-reported history. Display only: it never changes the model inputs, probabilities or bands.
    reported_history: dict = field(default_factory=lambda: {
        "diabetes": False, "hypertension": False, "cvd": False, "onBpMedication": False})


def _get(obj, name):
    """One accessor for ORM rows, Pydantic objects, SimpleNamespace and dicts."""
    return obj.get(name) if isinstance(obj, Mapping) else getattr(obj, name, None)


def _text(value):
    """Trimmed lowercase string, or None when null/blank."""
    if value is None:
        return None
    s = str(value).strip().lower()
    return s or None


def _number(value):
    """float or None (null/blank). Raises ValueError for non-numeric input."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    return float(value)


def screening_to_intake(screening):
    """Returns (intake_dict, AdapterReport). Raises NotEligibleError, MissingFieldsError, InvalidValuesError."""
    report = AdapterReport()
    missing, invalid = [], {}

    def num(name):
        try:
            return _number(_get(screening, name))
        except (TypeError, ValueError):
            invalid[name] = f"{name} must be a number"
            return None

    age = num("age")
    if age is None and "age" not in invalid:
        missing.append("age")
    elif age is not None and age < MIN_ADULT_AGE:
        raise NotEligibleError(f"Predictions are only available for adults (age >= {MIN_ADULT_AGE}), got {age:g}")

    # gender
    g = _text(_get(screening, "gender"))
    if g is None:
        missing.append("gender")
        gender = None
    else:
        gender = {"female": "Female", "male": "Male"}.get(g, "Other")

    # smoking history
    s = _text(_get(screening, "smoking_history"))
    if s in ("never", "former", "current"):
        smoking = s
    elif s in (None, "no_info", "no info"):
        smoking = "No Info"
        if s is None:
            report.assumptions.append("smoking_history missing: treated as 'No Info'")
    else:
        smoking = None
        invalid["smoking_history"] = f"smoking_history {s!r} is not one of never/former/current/no_info"

    sys_bp, dia_bp, glucose = num("systolic_bp"), num("diastolic_bp"), num("blood_glucose")
    for name, v in (("systolic_bp", sys_bp), ("diastolic_bp", dia_bp), ("blood_glucose", glucose)):
        if v is None and name not in invalid:
            missing.append(name)

    # BMI: provided, else computed from height (cm) and weight (kg)
    bmi = num("bmi")
    if bmi is None:
        height, weight = num("height"), num("weight")
        if height and weight and height > 0 and weight > 0:
            bmi = round(weight / (height / 100.0) ** 2, 1)
            report.estimated_fields.append({"field": "bmi_computed", "value": bmi,
                                            "reason": "computed from height (cm) and weight (kg): kg / m^2"})
        elif "bmi" not in invalid:
            missing.append("bmi")

    def yes_no(name, assume=True):
        v = _get(screening, name)
        t = _text("yes" if v is True else "no" if v is False else v)
        if t is None:
            if assume:
                report.assumptions.append(f"{name} missing: assumed 'no' (0)")
            return 0
        if t not in ("yes", "no"):
            invalid[name] = f"{name} must be 'yes' or 'no'"
            return None
        return 1 if t == "yes" else 0

    bp_meds = yes_no("on_bp_medication")
    heart_disease = yes_no("prev_cvd")
    # reported history: null means "not reported", no assumption entry
    prev_diabetes = yes_no("prev_diabetes", assume=False)
    prev_hypertension = yes_no("prev_hypertension", assume=False)

    # optional attributes (not on the screening form yet)
    hr = num("heart_rate")
    if hr is None:
        hr = DEFAULT_HEART_RATE_BPM
        report.estimated_fields.append({"field": "heart_rate", "value": hr,
                                        "reason": "not recorded: median heart rate (bpm) of the CVD training data"})
    cigs_in = num("cigarettes_per_day")
    current = smoking == "current"
    if current:
        cigs = cigs_in
        if cigs is None:
            cigs = DEFAULT_CIGS_PER_DAY_CURRENT_SMOKER
            report.estimated_fields.append({"field": "cigarettes_per_day", "value": cigs,
                                            "reason": "current smoker, not recorded: median cigarettes/day among current smokers in the CVD training data"})
    else:
        cigs = 0.0
        if cigs_in:
            report.warnings.append("cigarettes_per_day_ignored: patient is not a current smoker")

    if missing:
        raise MissingFieldsError(missing)
    if invalid:
        raise InvalidValuesError(list(invalid), list(invalid.values()))

    try:
        intake = ClinicalIntake(
            gender=gender, smoking_history=smoking, age=age, sysBP=sys_bp, diaBP=dia_bp,
            heart_disease=heart_disease, bmi=bmi, blood_glucose_level=glucose, heartRate=hr, BPMeds=bp_meds,
            sex=1 if gender == "Male" else 0, currentSmoker=1 if current else 0, cigsPerDay=cigs,
        ).to_raw_dict()
    except ValidationError as e:
        fields = []
        for err in e.errors():
            name = _INTAKE_TO_SCREENING.get(str(err["loc"][0]), str(err["loc"][0])) if err["loc"] else "?"
            if name not in fields:
                fields.append(name)
        raise InvalidValuesError(fields, [str(err["msg"]) for err in e.errors()]) from None

    for model, (lo, hi) in TRAIN_AGE_RANGE.items():
        if not lo <= age <= hi:
            report.warnings.append(
                f"age_outside_training_range: {model} model was trained on ages {lo}-{hi}, got {age:g}")
    report.reported_history = {"diabetes": prev_diabetes == 1, "hypertension": prev_hypertension == 1,
                               "cvd": heart_disease == 1, "onBpMedication": bp_meds == 1}
    for flag, code in (("diabetes", "reported_prior_diabetes"), ("hypertension", "reported_prior_hypertension"),
                       ("cvd", "reported_prior_cvd"), ("onBpMedication", "on_bp_medication")):
        if report.reported_history[flag]:
            report.warnings.append(code)
    return intake, report
