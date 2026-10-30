from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class FeatureContribution(BaseModel):
    feature: str
    label: str
    observed_value: Optional[Any] = None
    scaled_value: Optional[float] = None
    shap_value: float
    direction: str  # "increases_risk", "decreases_risk", "neutral"
    description: str


class HypertensionRuleDetails(BaseModel):
    systolic_bp: Optional[float] = None
    diastolic_bp: Optional[float] = None
    systolic_threshold: float = 140.0
    diastolic_threshold: float = 90.0
    systolic_threshold_met: bool = False
    diastolic_threshold_met: bool = False
    threshold_met: bool = False


class DiseaseExplanation(BaseModel):
    disease: str
    risk_level: Optional[str] = None
    probability: Optional[float] = None
    method: str  # "rule" or "ml_model"
    model_version: Optional[str] = None
    status: str  # "available" or "unavailable"
    unavailable_reason: Optional[str] = None
    rule_details: Optional[HypertensionRuleDetails] = None
    contributions: List[FeatureContribution] = Field(default_factory=list)
    summary_factors: List[str] = Field(default_factory=list)
    message: Optional[str] = None


class ScreeningExplanationResponse(BaseModel):
    screening_id: str
    patient_id: str
    disclaimer: str = (
        "This is a risk-screening aid, not a diagnosis. "
        "Results must be confirmed by a doctor with clinical testing."
    )
    explanation_status: str  # "available", "partially_available", "unavailable"
    hypertension: DiseaseExplanation
    diabetes: DiseaseExplanation
    cardiovascular: DiseaseExplanation
    estimated_fields: List[Dict[str, Any]] = Field(default_factory=list)
    reported_history: Dict[str, Any] = Field(default_factory=dict)
