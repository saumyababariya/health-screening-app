"""
CBAC Extracted Fields & Multimodal Extraction Schemas
Defines locked CBAC fields extracted from multimodal inputs (audio/voice, etc.).
All fields are Optional (None = not mentioned).
Invalid or out-of-range values fail validation in strict mode.
Includes lenient field-by-field validation helper (validate_lenient) that salvages
valid fields, nulls invalid fields with warnings, and nulls diastolic BP if >= systolic BP.
"""
from typing import Optional, Literal, List, Tuple, Dict, Any
from pydantic import BaseModel, Field, field_validator, model_validator


VALID_GENDERS = {"female", "male", "other"}
VALID_SMOKING = {"never", "former", "current", "no_info", "no info", "ever", "not current"}
VALID_ALCOHOL = {"never", "occasional", "regular"}
VALID_ACTIVITY = {"low", "moderate", "high"}
VALID_YES_NO = {"yes", "no"}


class CBACExtractedFields(BaseModel):
    """
    Extracted CBAC screening fields from voice/audio screening.
    Every field is Optional (None = not mentioned/unextracted).
    Enforces the locked field names, types, allowed values, and physiological ranges
    established across the ASHA screening schemas and clinical intake specifications.
    Note: heart_rate and cigarettes_per_day are excluded as they do not exist in the
    real screening form / Screening database schema.
    """
    # Demographics
    age: Optional[int] = Field(default=None, description="Age in years (1 to 120)")
    gender: Optional[Literal["Female", "Male", "Other", "female", "male", "other"]] = Field(
        default=None, description="Gender identity (female, male, other)"
    )

    # Lifestyle & Risk Factors
    smoking_history: Optional[Literal["never", "former", "current", "no_info", "No Info", "ever", "not current"]] = Field(
        default=None, description="Smoking history classification"
    )
    alcohol_use: Optional[Literal["never", "occasional", "regular"]] = Field(
        default=None, description="Alcohol consumption frequency"
    )
    physical_activity: Optional[Literal["low", "moderate", "high"]] = Field(
        default=None, description="Physical activity level"
    )

    # Measurements & Vitals
    waist_circumference: Optional[float] = Field(
        default=None, description="Waist circumference in cm (40.0 to 200.0)"
    )
    systolic_bp: Optional[float] = Field(
        default=None, description="Systolic Blood Pressure in mmHg (50.0 to 260.0)"
    )
    diastolic_bp: Optional[float] = Field(
        default=None, description="Diastolic Blood Pressure in mmHg (30.0 to 180.0)"
    )
    blood_glucose: Optional[float] = Field(
        default=None, description="Random Blood Glucose in mg/dL (40.0 to 600.0)"
    )
    height: Optional[float] = Field(
        default=None, description="Height in cm (50.0 to 250.0)"
    )
    weight: Optional[float] = Field(
        default=None, description="Weight in kg (10.0 to 300.0)"
    )
    bmi: Optional[float] = Field(
        default=None, description="Body Mass Index in kg/m² (10.0 to 75.0)"
    )

    # Family History
    family_history_diabetes: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Family history of diabetes (yes/no)"
    )
    family_history_hypertension: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Family history of hypertension (yes/no)"
    )
    family_history_heart_disease: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Family history of heart disease (yes/no)"
    )

    # Personal Medical History
    prev_diabetes: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Previous diabetes diagnosis (yes/no)"
    )
    prev_hypertension: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Previous hypertension diagnosis (yes/no)"
    )
    prev_cvd: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Previous CVD / heart disease (yes/no)"
    )
    on_bp_medication: Optional[Literal["yes", "no"]] = Field(
        default=None, description="Currently on blood pressure medication (yes/no)"
    )

    # Symptoms and Notes
    symptoms: Optional[str] = Field(
        default=None, description="Reported clinical symptoms"
    )
    notes: Optional[str] = Field(
        default=None, description="Screening or clinical notes"
    )

    # --- Range & Physiological Validators (Strict instantiation) ---

    @field_validator("age")
    @classmethod
    def validate_age(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and not (1 <= v <= 120):
            raise ValueError(f"Physiologically implausible age: {v}. Must be between 1 and 120 years.")
        return v

    @field_validator("waist_circumference")
    @classmethod
    def validate_waist(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (40.0 <= v <= 200.0):
            raise ValueError(f"Waist circumference out of valid range: {v}. Must be between 40.0 and 200.0 cm.")
        return v

    @field_validator("systolic_bp")
    @classmethod
    def validate_systolic_bp(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (50.0 <= v <= 260.0):
            raise ValueError(f"Systolic BP out of valid range: {v}. Must be between 50.0 and 260.0 mmHg.")
        return v

    @field_validator("diastolic_bp")
    @classmethod
    def validate_diastolic_bp(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (30.0 <= v <= 180.0):
            raise ValueError(f"Diastolic BP out of valid range: {v}. Must be between 30.0 and 180.0 mmHg.")
        return v

    @field_validator("blood_glucose")
    @classmethod
    def validate_blood_glucose(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (40.0 <= v <= 600.0):
            raise ValueError(f"Blood glucose out of valid range: {v}. Must be between 40.0 and 600.0 mg/dL.")
        return v

    @field_validator("height")
    @classmethod
    def validate_height(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (50.0 <= v <= 250.0):
            raise ValueError(f"Height out of valid range: {v}. Must be between 50.0 and 250.0 cm.")
        return v

    @field_validator("weight")
    @classmethod
    def validate_weight(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (10.0 <= v <= 300.0):
            raise ValueError(f"Weight out of valid range: {v}. Must be between 10.0 and 300.0 kg.")
        return v

    @field_validator("bmi")
    @classmethod
    def validate_bmi(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (10.0 <= v <= 75.0):
            raise ValueError(f"BMI out of valid range: {v}. Must be between 10.0 and 75.0 kg/m².")
        return v

    @model_validator(mode="after")
    def validate_blood_pressures(self):
        if self.systolic_bp is not None and self.diastolic_bp is not None:
            if self.diastolic_bp >= self.systolic_bp:
                raise ValueError(
                    f"Diastolic BP ({self.diastolic_bp}) must be strictly less than Systolic BP ({self.systolic_bp})."
                )
        return self

    @classmethod
    def validate_lenient(cls, raw_data: Dict[str, Any]) -> Tuple["CBACExtractedFields", List[str]]:
        """
        Validates raw extracted CBAC fields field-by-field.
        Any invalid or out-of-range field is set to None with an added warning.
        If diastolic BP >= systolic BP, diastolic BP is set to None with a warning.
        Returns (CBACExtractedFields, warnings).
        """
        return validate_cbac_fields(raw_data)


def validate_cbac_fields(raw_data: Dict[str, Any]) -> Tuple[CBACExtractedFields, List[str]]:
    """
    Helper function for field-by-field validation of raw CBAC extraction dictionaries.
    Validates each field independently, replacing invalid entries with None and collecting warnings.
    Applies the relational BP rule by nulling diastolic BP with a warning when diastolic >= systolic.
    """
    clean_dict: Dict[str, Any] = {}
    warnings: List[str] = []

    def check_num(field: str, val: Any, lo: float, hi: float, is_int: bool = False) -> Optional[float]:
        if val is None:
            return None
        try:
            if isinstance(val, bool):
                raise ValueError
            num = int(val) if is_int else float(val)
            if is_int and not isinstance(val, str) and num != val:
                raise ValueError
        except (ValueError, TypeError, OverflowError):
            warnings.append(f"Invalid {field}: not a valid {'whole number' if is_int else 'number'}. Field set to null for manual entry.")
            return None
        if not (lo <= num <= hi):
            warnings.append(f"Out-of-range {field}: expected between {lo} and {hi}. Field set to null for manual entry.")
            return None
        return num

    def check_cat(field: str, val: Any, allowed: set, canonical_map: dict = None) -> Optional[str]:
        if val is None:
            return None
        s = str(val).strip().lower()
        if s not in allowed:
            warnings.append(f"Invalid {field}: expected one of {sorted(allowed)}. Field set to null for manual entry.")
            return None
        if canonical_map and s in canonical_map:
            return canonical_map[s]
        return s

    for field, val in (raw_data or {}).items():
        if field == "age":
            clean_dict["age"] = check_num("age", val, 1, 120, is_int=True)
        elif field == "gender":
            clean_dict["gender"] = check_cat("gender", val, VALID_GENDERS, {"female": "female", "male": "male", "other": "other"})
        elif field == "smoking_history":
            clean_dict["smoking_history"] = check_cat("smoking_history", val, VALID_SMOKING, {"no info": "no_info", "no_info": "no_info"})
        elif field == "alcohol_use":
            clean_dict["alcohol_use"] = check_cat("alcohol_use", val, VALID_ALCOHOL)
        elif field == "physical_activity":
            clean_dict["physical_activity"] = check_cat("physical_activity", val, VALID_ACTIVITY)
        elif field == "waist_circumference":
            clean_dict["waist_circumference"] = check_num("waist_circumference", val, 40.0, 200.0)
        elif field == "systolic_bp":
            clean_dict["systolic_bp"] = check_num("systolic_bp", val, 50.0, 260.0)
        elif field == "diastolic_bp":
            clean_dict["diastolic_bp"] = check_num("diastolic_bp", val, 30.0, 180.0)
        elif field == "blood_glucose":
            clean_dict["blood_glucose"] = check_num("blood_glucose", val, 40.0, 600.0)
        elif field == "height":
            clean_dict["height"] = check_num("height", val, 50.0, 250.0)
        elif field == "weight":
            clean_dict["weight"] = check_num("weight", val, 10.0, 300.0)
        elif field == "bmi":
            clean_dict["bmi"] = check_num("bmi", val, 10.0, 75.0)
        elif field in (
            "family_history_diabetes",
            "family_history_hypertension",
            "family_history_heart_disease",
            "prev_diabetes",
            "prev_hypertension",
            "prev_cvd",
            "on_bp_medication",
        ):
            clean_dict[field] = check_cat(field, val, VALID_YES_NO)
        elif field in ("symptoms", "notes"):
            if val is not None and not isinstance(val, str):
                warnings.append(f"Invalid {field}: expected text. Field set to null.")
            clean_dict[field] = (val.strip() or None) if isinstance(val, str) else None

    # Relational Blood Pressure Rule: Diastolic must be < Systolic
    sys_val = clean_dict.get("systolic_bp")
    dia_val = clean_dict.get("diastolic_bp")
    if sys_val is not None and dia_val is not None:
        if dia_val >= sys_val:
            warnings.append(
                "Diastolic BP must be strictly less than systolic BP. "
                "Diastolic BP set to null for manual entry."
            )
            clean_dict["diastolic_bp"] = None

    return CBACExtractedFields(**clean_dict), warnings


def get_missing_cbac_fields(fields: CBACExtractedFields) -> list[str]:
    """Return null fields, excluding the two optional free-text fields."""
    return [
        name for name, value in fields.model_dump().items()
        if value is None and name not in {"symptoms", "notes"}
    ]


class AudioExtractionResponse(BaseModel):
    """Response contract for POST /api/extract/audio"""
    transcript_or_text: str = Field(..., description="Transcribed audio or extracted text")
    fields: CBACExtractedFields = Field(..., description="Mapped CBAC screening fields")
    missing_fields: List[str] = Field(default_factory=list, description="Null CBAC fields except symptoms and notes")
    warnings: List[str] = Field(default_factory=list, description="Quality, clinical, or parsing warnings")
    attachment_id: Optional[int] = Field(default=None, description="Persisted attachment ID if linked to patient")
