"""
Patient Priority and High-Risk Service

Provides canonical business logic for:
1. Determining a patient's overall risk level from their latest completed screening.
2. Counting distinct high-risk patients across the clinic population.
3. Querying the prioritized patient list ordered deterministically:
   - Priority 1: High Risk (at least one High disease prediction)
   - Priority 2: Medium Risk (no High, at least one Medium disease prediction)
   - Priority 3: Low Risk (no High, no Medium, at least one Low disease prediction)
   - Priority 4: Unassessed (no completed screening or no predictions available)
   Secondary ordering: latest screening timestamp descending (nulls last), then patient_id ascending.
"""

from typing import List, Dict, Optional, Tuple, Any
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import func, case, distinct, or_, and_

from app.models.patient import Patient
from app.models.screening import Screening
from app.models.prediction import Prediction

CANONICAL_DISEASES = ("diabetes", "hypertension", "cardiovascular")

RISK_LEVEL_RANKS = {
    "High": 1,
    "Medium": 2,
    "Low": 3,
    "Unassessed": 4,
}

RANK_TO_RISK_LEVEL = {
    1: "High",
    2: "Medium",
    3: "Low",
    4: "Unassessed",
}

VALID_RISK_LEVELS = {"High", "Medium", "Low", "Unassessed"}
VALID_DISEASE_RISKS = {"High", "Medium", "Low"}
VALID_DATE_PRESETS = {"today", "this_week", "all"}


def _escape_like_pattern(term: str) -> str:
    """Escape SQL LIKE/ILIKE wildcards so user input is treated as literal text."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def compute_overall_risk(disease_risks: Dict[str, Optional[str]]) -> str:
    """
    Canonical pure-Python high-risk rule.
    A patient is High Risk if their latest completed screening contains at least
    one High prediction for diabetes, hypertension, or cardiovascular disease.
    Medium Risk if no High and at least one Medium prediction.
    Low Risk if no High/Medium and at least one Low prediction.
    Unassessed if no predictions exist.
    """
    values = [disease_risks.get(d) for d in CANONICAL_DISEASES if disease_risks.get(d)]
    if not values:
        return "Unassessed"
    if any(v == "High" for v in values):
        return "High"
    if any(v == "Medium" for v in values):
        return "Medium"
    if all(v == "Low" for v in values):
        return "Low"
    return "Unassessed"


def is_high_risk(disease_risks: Dict[str, Optional[str]]) -> bool:
    """Returns True if the patient meets the canonical High Risk definition."""
    return compute_overall_risk(disease_risks) == "High"


def get_latest_screenings_subquery(db: Session):
    """
    Returns a window-function subquery assigning rn=1 to each patient's latest
    completed screening using screening_date descending, with primary key id
    descending as a deterministic tie-breaker.
    """
    return (
        db.query(
            Screening.id.label("screening_pk"),
            Screening.screening_id.label("screening_id"),
            Screening.patient_id.label("patient_id"),
            Screening.screening_date.label("screening_date"),
            Screening.age.label("screening_age"),
            Screening.gender.label("screening_gender"),
            Screening.asha_user_id.label("asha_user_id"),
            func.row_number().over(
                partition_by=Screening.patient_id,
                order_by=(Screening.screening_date.desc().nullslast(), Screening.id.desc())
            ).label("rn")
        )
        .subquery()
    )


def get_high_risk_patient_count(db: Session) -> int:
    """
    Count distinct patients whose latest completed screening contains at least
    one High prediction for diabetes, hypertension, or cardiovascular disease.

    Avoids counting:
    - Multiple High disease predictions on the same screening as multiple patients.
    - Historical screenings as additional patients.
    - Recomputed duplicate prediction rows as additional patients.
    """
    latest_screenings = get_latest_screenings_subquery(db)
    count = (
        db.query(func.count(distinct(latest_screenings.c.patient_id)))
        .select_from(latest_screenings)
        .join(
            Prediction,
            Prediction.screening_id == latest_screenings.c.screening_id
        )
        .filter(
            latest_screenings.c.rn == 1,
            Prediction.risk_level == "High",
            Prediction.disease.in_(CANONICAL_DISEASES)
        )
        .scalar()
    )
    return count or 0


def get_followups_due_count(db: Session, asha_user_id: Optional[str] = None) -> int:
    """
    Canonical follow-up calculation:
    A patient has a follow-up due if their latest completed screening (rn=1) contains
    at least one High prediction for diabetes, hypertension, or cardiovascular disease,
    AND there is no completed follow-up action recorded for that latest screening.

    If a follow-up action is subsequently completed in follow_ups, or if the patient receives
    a subsequent screening visit where the risk level is no longer High, they are excluded.
    """
    from app.models.follow_up import FollowUp
    latest_screenings = get_latest_screenings_subquery(db)

    completed_followup_subquery = (
        db.query(FollowUp.screening_id)
        .filter(FollowUp.status == "completed")
        .subquery()
    )

    query = (
        db.query(func.count(distinct(latest_screenings.c.patient_id)))
        .select_from(latest_screenings)
        .join(
            Prediction,
            Prediction.screening_id == latest_screenings.c.screening_id
        )
        .outerjoin(
            completed_followup_subquery,
            completed_followup_subquery.c.screening_id == latest_screenings.c.screening_id
        )
        .filter(
            latest_screenings.c.rn == 1,
            Prediction.risk_level == "High",
            Prediction.disease.in_(CANONICAL_DISEASES),
            completed_followup_subquery.c.screening_id.is_(None)
        )
    )

    if asha_user_id:
        query = query.filter(latest_screenings.c.asha_user_id == asha_user_id)

    return query.scalar() or 0


def get_completed_followups_count(db: Session, asha_user_id: Optional[str] = None) -> int:
    """
    Counts distinct patients with a completed follow-up record.
    """
    from app.models.follow_up import FollowUp
    query = db.query(func.count(distinct(FollowUp.patient_id))).filter(FollowUp.status == "completed")
    if asha_user_id:
        query = query.filter(FollowUp.assigned_to == asha_user_id)
    return query.scalar() or 0


def get_patient_priority_list(
    db: Session,
    skip: int = 0,
    limit: int = 20,
    risk_level: Optional[str] = None,
    disease: Optional[str] = None,
    disease_risk: Optional[str] = None,
    date_preset: Optional[str] = None,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    q: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Tuple[List[Dict[str, Any]], int]:
    """
    Fetch a paginated list of distinct patients ordered by risk priority:
    1. High Risk
    2. Medium Risk
    3. Low Risk
    4. Unassessed (patients with no screening or no predictions)

    Secondary ordering: latest screening_date descending (nulls last), then patient_id ascending.

    Supports optional service-layer filtering criteria:
    - risk_level: High, Medium, Low, Unassessed
    - disease: diabetes, hypertension, cardiovascular
    - disease_risk: High, Medium, Low
    - date_preset: today, this_week, all
    - date_from, date_to: explicit screening datetime bounds
    - q: case-insensitive substring search on patient name or patient ID
    - now: reference datetime for testable relative date preset calculation

    Returns: (patient_items, filtered_total_count)
    """
    latest_screenings = get_latest_screenings_subquery(db)

    # Risk rank expression: 1=High, 2=Medium, 3=Low, 4=Unassessed
    risk_rank_expr = case(
        (func.count(case(((Prediction.risk_level == "High"), 1))) > 0, 1),
        (func.count(case(((Prediction.risk_level == "Medium"), 1))) > 0, 2),
        (func.count(case(((Prediction.risk_level == "Low"), 1))) > 0, 3),
        else_=4
    )

    hyp_expr = case(
        (func.count(case(((Prediction.disease == "hypertension") & (Prediction.risk_level == "High"), 1))) > 0, "High"),
        (func.count(case(((Prediction.disease == "hypertension") & (Prediction.risk_level == "Medium"), 1))) > 0, "Medium"),
        (func.count(case(((Prediction.disease == "hypertension") & (Prediction.risk_level == "Low"), 1))) > 0, "Low"),
        else_=None
    )
    diab_expr = case(
        (func.count(case(((Prediction.disease == "diabetes") & (Prediction.risk_level == "High"), 1))) > 0, "High"),
        (func.count(case(((Prediction.disease == "diabetes") & (Prediction.risk_level == "Medium"), 1))) > 0, "Medium"),
        (func.count(case(((Prediction.disease == "diabetes") & (Prediction.risk_level == "Low"), 1))) > 0, "Low"),
        else_=None
    )
    cvd_expr = case(
        (func.count(case(((Prediction.disease == "cardiovascular") & (Prediction.risk_level == "High"), 1))) > 0, "High"),
        (func.count(case(((Prediction.disease == "cardiovascular") & (Prediction.risk_level == "Medium"), 1))) > 0, "Medium"),
        (func.count(case(((Prediction.disease == "cardiovascular") & (Prediction.risk_level == "Low"), 1))) > 0, "Low"),
        else_=None
    )

    has_pred_expr = func.count(Prediction.id) > 0

    base_subquery = (
        db.query(
            Patient.patient_id,
            Patient.name,
            func.coalesce(Patient.age, latest_screenings.c.screening_age).label("age"),
            func.coalesce(Patient.gender, latest_screenings.c.screening_gender).label("gender"),
            latest_screenings.c.screening_id,
            latest_screenings.c.screening_date,
            hyp_expr.label("hypertension_risk"),
            diab_expr.label("diabetes_risk"),
            cvd_expr.label("cardiovascular_risk"),
            risk_rank_expr.label("risk_rank"),
            has_pred_expr.label("has_prediction"),
        )
        .outerjoin(
            latest_screenings,
            (latest_screenings.c.patient_id == Patient.patient_id) & (latest_screenings.c.rn == 1)
        )
        .outerjoin(
            Prediction,
            (Prediction.screening_id == latest_screenings.c.screening_id) & (Prediction.disease.in_(CANONICAL_DISEASES))
        )
        .group_by(
            Patient.id,
            Patient.patient_id,
            Patient.name,
            Patient.age,
            Patient.gender,
            latest_screenings.c.screening_id,
            latest_screenings.c.screening_date,
            latest_screenings.c.screening_age,
            latest_screenings.c.screening_gender
        )
        .subquery("patient_priority_base")
    )

    filters = []

    # 1. Risk-level filter (High, Medium, Low, Unassessed)
    if risk_level is not None:
        if risk_level not in VALID_RISK_LEVELS:
            raise ValueError(
                f"Invalid risk_level '{risk_level}'. Allowed values: {', '.join(sorted(VALID_RISK_LEVELS))}"
            )
        target_rank = RISK_LEVEL_RANKS[risk_level]
        filters.append(base_subquery.c.risk_rank == target_rank)

    # 2. Disease and Disease-Risk filters
    if disease is not None:
        d_norm = disease.strip().lower()
        if d_norm not in CANONICAL_DISEASES:
            raise ValueError(
                f"Invalid disease '{disease}'. Allowed values: {', '.join(CANONICAL_DISEASES)}"
            )

        disease_col = {
            "diabetes": base_subquery.c.diabetes_risk,
            "hypertension": base_subquery.c.hypertension_risk,
            "cardiovascular": base_subquery.c.cardiovascular_risk,
        }[d_norm]

        if disease_risk is not None:
            if disease_risk not in VALID_DISEASE_RISKS:
                raise ValueError(
                    f"Invalid disease_risk '{disease_risk}'. Allowed values: {', '.join(sorted(VALID_DISEASE_RISKS))}"
                )
            filters.append(disease_col == disease_risk)
        else:
            filters.append(disease_col.isnot(None))

    elif disease_risk is not None:
        if disease_risk not in VALID_DISEASE_RISKS:
            raise ValueError(
                f"Invalid disease_risk '{disease_risk}'. Allowed values: {', '.join(sorted(VALID_DISEASE_RISKS))}"
            )
        # At least one canonical disease has that risk level on latest screening
        filters.append(
            or_(
                base_subquery.c.diabetes_risk == disease_risk,
                base_subquery.c.hypertension_risk == disease_risk,
                base_subquery.c.cardiovascular_risk == disease_risk,
            )
        )

    # 3. Date filters (preset and/or explicit bounds)
    resolved_from = date_from
    resolved_to = date_to

    if date_preset:
        preset_norm = date_preset.strip().lower()
        if preset_norm not in VALID_DATE_PRESETS:
            raise ValueError(
                f"Invalid date_preset '{date_preset}'. Allowed values: {', '.join(sorted(VALID_DATE_PRESETS))}"
            )

        if preset_norm != "all":
            ref_now = now or datetime.utcnow()
            if preset_norm == "today":
                start_today = ref_now.replace(hour=0, minute=0, second=0, microsecond=0)
                end_today = start_today + timedelta(days=1) - timedelta(microseconds=1)
                resolved_from = start_today if resolved_from is None else resolved_from
                resolved_to = end_today if resolved_to is None else resolved_to
            elif preset_norm == "this_week":
                start_week = (ref_now - timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
                end_week = ref_now.replace(hour=23, minute=59, second=59, microsecond=999999)
                resolved_from = start_week if resolved_from is None else resolved_from
                resolved_to = end_week if resolved_to is None else resolved_to

    if resolved_from is not None and resolved_to is not None:
        if resolved_from > resolved_to:
            raise ValueError(
                f"Invalid date range: date_from ({resolved_from}) must not be greater than date_to ({resolved_to})"
            )

    date_filtered = False
    if resolved_from is not None:
        filters.append(base_subquery.c.screening_date >= resolved_from)
        date_filtered = True
    if resolved_to is not None:
        filters.append(base_subquery.c.screening_date <= resolved_to)
        date_filtered = True
    if date_filtered:
        # Exclude patients with no screening timestamp under active date filters
        filters.append(base_subquery.c.screening_date.isnot(None))

    # 4. Patient search (case-insensitive substring match on name or patient_id)
    if q is not None:
        search_term = q.strip()
        if search_term:
            escaped_term = f"%{_escape_like_pattern(search_term)}%"
            filters.append(
                or_(
                    base_subquery.c.name.ilike(escaped_term, escape="\\"),
                    base_subquery.c.patient_id.ilike(escaped_term, escape="\\"),
                )
            )

    filtered_query = db.query(
        base_subquery.c.patient_id,
        base_subquery.c.name,
        base_subquery.c.age,
        base_subquery.c.gender,
        base_subquery.c.screening_id,
        base_subquery.c.screening_date,
        base_subquery.c.hypertension_risk,
        base_subquery.c.diabetes_risk,
        base_subquery.c.cardiovascular_risk,
        base_subquery.c.risk_rank,
        base_subquery.c.has_prediction,
    )

    if filters:
        filtered_query = filtered_query.filter(and_(*filters))

    # Calculate filtered total count before pagination
    total = db.query(func.count()).select_from(filtered_query.subquery()).scalar() or 0

    rows = (
        filtered_query
        .order_by(
            base_subquery.c.risk_rank.asc(),
            base_subquery.c.screening_date.desc().nullslast(),
            base_subquery.c.patient_id.asc()
        )
        .offset(skip)
        .limit(limit)
        .all()
    )

    items = []
    for r in rows:
        disease_risks = {
            "hypertension": r.hypertension_risk,
            "diabetes": r.diabetes_risk,
            "cardiovascular": r.cardiovascular_risk,
        }
        overall_risk = RANK_TO_RISK_LEVEL.get(r.risk_rank, "Unassessed")
        items.append({
            "patient_id": r.patient_id,
            "name": r.name,
            "age": r.age,
            "gender": r.gender,
            "latest_screening_id": r.screening_id,
            "latest_screening_date": r.screening_date,
            "disease_risks": disease_risks,
            "overall_risk_level": overall_risk,
            "has_prediction": bool(r.has_prediction),
        })

    return items, total

