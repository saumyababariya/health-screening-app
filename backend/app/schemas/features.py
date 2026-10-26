"""
Feature Schema Definitions (Week 6 — Task 1)
Defines locked Pydantic schemas for PatientIdentity, ClinicalIntake, and PredictRequest.
Includes strict physiological validators and verbatim categorical types.
"""
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


class PatientIdentity(BaseModel):
    """
    Patient identity and administrative information.
    IMPORTANT: Identity fields MUST NEVER enter the ML feature vectors or SHAP explanations.
    """
    patient_id: Optional[str] = Field(default=None, description="Unique patient identifier")
    name: Optional[str] = Field(default=None, description="Patient full name")
    aadhaar: Optional[str] = Field(default=None, description="Patient Aadhaar identification")
    asha_worker_id: Optional[str] = Field(default=None, description="ASHA worker identification ID")


class ClinicalIntake(BaseModel):
    """
    Clinical measurements and self-reported intake metrics.
    Defines physiological validation constraints and verbatim categorical literals.
    """
    # Categorical Literals
    gender: Literal["Female", "Male", "Other"] = Field(
        ..., description="Gender identity (Female, Male, Other)"
    )
    smoking_history: Literal["No Info", "current", "ever", "former", "never", "not current"] = Field(
        ..., description="Exact smoking history classification"
    )

    # Numerical Measurements with Physiological Constraints
    age: float = Field(..., description="Age in years (1 to 120)")
    sysBP: float = Field(..., description="Systolic Blood Pressure in mmHg (50 to 260)")
    diaBP: float = Field(..., description="Diastolic Blood Pressure in mmHg (30 to 180)")
    heart_disease: int = Field(..., description="Self-reported heart disease flag (0 or 1)")
    bmi: float = Field(..., description="Body Mass Index in kg/m² (10.0 to 75.0)")
    blood_glucose_level: float = Field(..., description="Blood glucose level in mg/dL (40.0 to 600.0)")
    heartRate: float = Field(..., description="Resting heart rate in bpm (30 to 240)")
    BPMeds: int = Field(..., description="Blood pressure medication flag (0 or 1)")

    # Optional / Derived CVD-specific fields
    sex: Optional[int] = Field(default=None, description="CVD sex flag (0=Female/Other, 1=Male)")
    currentSmoker: Optional[int] = Field(default=None, description="CVD current smoker flag (0 or 1)")
    cigsPerDay: Optional[float] = Field(default=0.0, description="Cigarettes per day (0.0 to 120.0)")
    BMI: Optional[float] = Field(default=None, description="CVD Body Mass Index (synced from bmi if None)")
    glucose: Optional[float] = Field(default=None, description="CVD blood glucose level (synced from blood_glucose_level if None)")

    # --- Physiological Validators ---

    @field_validator("age")
    @classmethod
    def validate_age(cls, v: float) -> float:
        if not (1 <= v <= 120):
            raise ValueError(f"Physiologically implausible age: {v}. Must be between 1 and 120 years.")
        return v

    @field_validator("sysBP")
    @classmethod
    def validate_sysBP(cls, v: float) -> float:
        if not (50.0 <= v <= 260.0):
            raise ValueError(f"Physiologically implausible systolic BP: {v}. Must be between 50.0 and 260.0 mmHg.")
        return v

    @field_validator("diaBP")
    @classmethod
    def validate_diaBP(cls, v: float) -> float:
        if not (30.0 <= v <= 180.0):
            raise ValueError(f"Physiologically implausible diastolic BP: {v}. Must be between 30.0 and 180.0 mmHg.")
        return v

    @field_validator("heartRate")
    @classmethod
    def validate_heartRate(cls, v: float) -> float:
        if not (30.0 <= v <= 240.0):
            raise ValueError(f"Physiologically implausible heart rate: {v}. Must be between 30.0 and 240.0 bpm.")
        return v

    @field_validator("bmi", "BMI")
    @classmethod
    def validate_bmi(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (10.0 <= v <= 75.0):
            raise ValueError(f"Physiologically implausible BMI: {v}. Must be between 10.0 and 75.0 kg/m².")
        return v

    @field_validator("blood_glucose_level", "glucose")
    @classmethod
    def validate_glucose(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (40.0 <= v <= 600.0):
            raise ValueError(f"Physiologically implausible blood glucose: {v}. Must be between 40.0 and 600.0 mg/dL.")
        return v

    @field_validator("cigsPerDay")
    @classmethod
    def validate_cigsPerDay(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and not (0.0 <= v <= 120.0):
            raise ValueError(f"Physiologically implausible cigsPerDay: {v}. Must be between 0.0 and 120.0.")
        return v

    @field_validator("heart_disease", "BPMeds", "currentSmoker", "sex")
    @classmethod
    def validate_binary_flags(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v not in (0, 1):
            raise ValueError(f"Binary flag must be 0 or 1, got {v}.")
        return v

    # --- Derived Field Population ---

    @model_validator(mode="after")
    def populate_derived_fields(self):
        if self.sex is None:
            self.sex = 1 if self.gender == "Male" else 0
        if self.BMI is None:
            self.BMI = self.bmi
        if self.glucose is None:
            self.glucose = self.blood_glucose_level
        if self.currentSmoker is None:
            self.currentSmoker = 1 if self.smoking_history in ["current", "ever"] else 0
        if self.cigsPerDay is None:
            self.cigsPerDay = 0.0
        return self

    def to_raw_dict(self) -> dict:
        """Returns flat dictionary with all required ML features for HealthScreeningPredictor."""
        return {
            "gender": self.gender,
            "age": self.age,
            "sysBP": self.sysBP,
            "diaBP": self.diaBP,
            "heart_disease": self.heart_disease,
            "smoking_history": self.smoking_history,
            "bmi": self.bmi,
            "blood_glucose_level": self.blood_glucose_level,
            "heartRate": self.heartRate,
            "BPMeds": self.BPMeds,
            "sex": self.sex,
            "currentSmoker": self.currentSmoker,
            "cigsPerDay": self.cigsPerDay,
            "BMI": self.BMI,
            "glucose": self.glucose,
        }


class PredictRequest(BaseModel):
    """
    Unified Prediction Request Schema.
    Combines optional patient identity and required clinical intake features.
    """
    patient_identity: Optional[PatientIdentity] = Field(
        default=None, description="Optional patient identity metadata (NEVER passed to ML models)"
    )
    clinical_intake: ClinicalIntake = Field(
        ..., description="Clinical intake metrics used for risk predictions"
    )

    def to_raw_predictor_dict(self) -> dict:
        """Extracts clinical metrics and excludes patient identity fields for ML predictor."""
        return self.clinical_intake.to_raw_dict()
