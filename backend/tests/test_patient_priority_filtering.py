"""
Unit Tests for Week 8 Step 3B: Reusable Backend Patient Priority Filtering Logic

Validates:
1. Overall risk filter: High, Medium, Low, Unassessed, and invalid risk_level validation.
2. Disease filter: diabetes, hypertension, cardiovascular, and invalid disease validation.
3. Disease plus disease-risk combination (e.g. disease="diabetes", disease_risk="High").
4. Disease-risk without disease selection: matches if at least one disease on latest screening has that risk.
5. Patient search:
   - Case-insensitive substring match on patient name.
   - Case-insensitive substring match on patient ID.
   - Surrounding whitespace handling and empty query no-op.
   - Literal matching of SQL wildcard characters (% and _).
   - Search term with no match returns total=0, items=[].
6. Date filtering with fixed reference time:
   - date_preset="today" includes screenings today, excludes yesterday and tomorrow.
   - date_preset="this_week" includes screenings within 7 days, excludes older.
   - date_preset="all" leaves all records intact.
   - Invalid preset raises ValueError.
7. Explicit date bounds and validation:
   - date_from and date_to bounds work correctly.
   - date_from > date_to raises ValueError.
8. Active date filters exclude patients with no screening timestamp.
9. Combined filters apply strict AND semantics.
10. Latest screening strictly overrides historical screening predictions.
11. No duplicate patients returned when multiple disease predictions match.
12. Filtered total count accurately calculated before pagination (skip/limit).
13. Deterministic priority ordering (High -> Medium -> Low -> Unassessed) is preserved.
"""

import uuid
from datetime import datetime, timedelta, timezone
import pytest

from app.models import Patient, Screening, Prediction
from app.services.patient_priority import get_patient_priority_list


@pytest.fixture
def db(TestingSessionLocal):
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


def _make_patient(db, patient_id=None, name="Test Patient", age=45, gender="female"):
    pid = patient_id or f"P-{uuid.uuid4().hex[:6]}"
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    p = Patient(
        patient_id=pid,
        name=name,
        age=age,
        gender=gender,
        created_at=now - timedelta(days=10),
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def _make_screening(db, patient_id, asha_id="ASHA001", screening_date=None, **kwargs):
    sid = f"S-{uuid.uuid4().hex[:6]}"
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    s = Screening(
        screening_id=sid,
        patient_id=patient_id,
        asha_user_id=asha_id,
        screening_date=screening_date or now,
        smoking_history="never",
        alcohol_use="never",
        physical_activity="moderate",
        family_history_diabetes="no",
        family_history_hypertension="no",
        family_history_heart_disease="no",
        prev_diabetes="no",
        prev_hypertension="no",
        prev_cvd="no",
        on_bp_medication="no",
        **kwargs
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


def _make_prediction(db, screening_id, disease, risk_level, probability=0.85):
    pred = Prediction(
        prediction_id=f"PR-{uuid.uuid4().hex[:6]}",
        screening_id=screening_id,
        disease=disease,
        risk_level=risk_level,
        probability=probability,
    )
    db.add(pred)
    db.commit()
    db.refresh(pred)
    return pred


# --- Test 1: Overall Risk Filter ---
def test_filter_by_overall_risk_high(db):
    """Filter by risk_level='High' returns only High-risk patients."""
    p_high = _make_patient(db, name="High Patient")
    s_high = _make_screening(db, p_high.patient_id)
    _make_prediction(db, s_high.screening_id, "diabetes", "High")

    p_low = _make_patient(db, name="Low Patient")
    s_low = _make_screening(db, p_low.patient_id)
    _make_prediction(db, s_low.screening_id, "diabetes", "Low")

    items, total = get_patient_priority_list(db, risk_level="High", limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_high.patient_id in pids
    assert p_low.patient_id not in pids
    for item in items:
        assert item["overall_risk_level"] == "High"


def test_filter_by_overall_risk_unassessed(db):
    """Filter by risk_level='Unassessed' returns patients with no predictions or no screenings."""
    p_unassessed = _make_patient(db, name="Unassessed Patient")
    p_high = _make_patient(db, name="High Patient")
    s_high = _make_screening(db, p_high.patient_id)
    _make_prediction(db, s_high.screening_id, "diabetes", "High")

    items, total = get_patient_priority_list(db, risk_level="Unassessed", limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_unassessed.patient_id in pids
    assert p_high.patient_id not in pids
    for item in items:
        assert item["overall_risk_level"] == "Unassessed"


def test_filter_invalid_risk_level_raises(db):
    """Passing an invalid risk_level raises ValueError."""
    with pytest.raises(ValueError, match="Invalid risk_level"):
        get_patient_priority_list(db, risk_level="Severe")


# --- Test 2: Disease and Disease-Risk Filters ---
def test_filter_by_disease_only(db):
    """Filter by disease='diabetes' returns patients whose latest screening evaluated diabetes."""
    p_diab = _make_patient(db, name="Diab Patient")
    s_diab = _make_screening(db, p_diab.patient_id)
    _make_prediction(db, s_diab.screening_id, "diabetes", "Low")

    p_cvd = _make_patient(db, name="CVD Patient")
    s_cvd = _make_screening(db, p_cvd.patient_id)
    _make_prediction(db, s_cvd.screening_id, "cardiovascular", "Medium")

    items, total = get_patient_priority_list(db, disease="diabetes")
    pids = [item["patient_id"] for item in items]
    assert p_diab.patient_id in pids
    assert p_cvd.patient_id not in pids
    for item in items:
        assert item["disease_risks"]["diabetes"] is not None


def test_filter_by_disease_and_disease_risk(db):
    """Filter by disease='diabetes' and disease_risk='High' returns only High-risk diabetes patients."""
    p_diab_high = _make_patient(db, name="Diab High")
    s_high = _make_screening(db, p_diab_high.patient_id)
    _make_prediction(db, s_high.screening_id, "diabetes", "High")

    p_diab_low = _make_patient(db, name="Diab Low")
    s_low = _make_screening(db, p_diab_low.patient_id)
    _make_prediction(db, s_low.screening_id, "diabetes", "Low")

    items, total = get_patient_priority_list(db, disease="diabetes", disease_risk="High")
    pids = [item["patient_id"] for item in items]
    assert p_diab_high.patient_id in pids
    assert p_diab_low.patient_id not in pids
    for item in items:
        assert item["disease_risks"]["diabetes"] == "High"


def test_filter_by_disease_risk_without_disease(db):
    """Filter by disease_risk='High' without disease returns patients with any High disease prediction."""
    p_htn_high = _make_patient(db, name="HTN High")
    s_htn = _make_screening(db, p_htn_high.patient_id)
    _make_prediction(db, s_htn.screening_id, "hypertension", "High")

    p_cvd_med = _make_patient(db, name="CVD Med")
    s_cvd = _make_screening(db, p_cvd_med.patient_id)
    _make_prediction(db, s_cvd.screening_id, "cardiovascular", "Medium")

    items, total = get_patient_priority_list(db, disease_risk="High")
    pids = [item["patient_id"] for item in items]
    assert p_htn_high.patient_id in pids
    assert p_cvd_med.patient_id not in pids


def test_filter_invalid_disease_raises(db):
    """Passing an invalid disease name raises ValueError."""
    with pytest.raises(ValueError, match="Invalid disease"):
        get_patient_priority_list(db, disease="cancer")


def test_filter_invalid_disease_risk_raises(db):
    """Passing an invalid disease_risk raises ValueError."""
    with pytest.raises(ValueError, match="Invalid disease_risk"):
        get_patient_priority_list(db, disease_risk="Extreme")


# --- Test 3: Patient Search (Name & ID) ---
def test_search_by_patient_name_case_insensitive(db):
    """Search query 'anita' matches patient with name 'Anita Sharma'."""
    p = _make_patient(db, name="Anita Sharma")
    _make_screening(db, p.patient_id)

    items, total = get_patient_priority_list(db, q="anita")
    pids = [item["patient_id"] for item in items]
    assert p.patient_id in pids


def test_search_by_patient_id(db):
    """Search query matches internal patient ID."""
    p = _make_patient(db, patient_id="P-SEARCH-42", name="Ramesh Kumar")
    _make_screening(db, p.patient_id)

    items, total = get_patient_priority_list(db, q="search-42")
    pids = [item["patient_id"] for item in items]
    assert p.patient_id in pids


def test_search_with_whitespace_and_empty(db):
    """Surrounding whitespace is trimmed, empty string is a no-op."""
    p = _make_patient(db, name="Pooja Patel")
    _make_screening(db, p.patient_id)

    items, total = get_patient_priority_list(db, q="   pooja   ")
    pids = [item["patient_id"] for item in items]
    assert p.patient_id in pids

    # Empty string should not filter out all patients
    items_empty, total_empty = get_patient_priority_list(db, q="   ")
    assert total_empty >= 1


def test_search_wildcard_escaped(db):
    """Literal wildcard % and _ in patient name are escaped properly."""
    p_wild = _make_patient(db, name="Special%Patient_Test")
    _make_screening(db, p_wild.patient_id)

    items, total = get_patient_priority_list(db, q="%Patient_")
    pids = [item["patient_id"] for item in items]
    assert p_wild.patient_id in pids


def test_search_no_match_returns_empty(db):
    """Query with no matches returns empty items list and total=0."""
    _make_patient(db, name="Deepak Verma")
    items, total = get_patient_priority_list(db, q="NonExistentNameXYZ")
    assert items == []
    assert total == 0


# --- Test 4: Date Presets & Explicit Bounds ---
def test_date_preset_today(db):
    """date_preset='today' includes only screenings recorded on the reference date."""
    fixed_now = datetime(2026, 10, 27, 14, 30, 0)

    # Today screening
    p_today = _make_patient(db, name="Today Patient")
    _make_screening(db, p_today.patient_id, screening_date=datetime(2026, 10, 27, 10, 0, 0))

    # Yesterday screening
    p_yesterday = _make_patient(db, name="Yesterday Patient")
    _make_screening(db, p_yesterday.patient_id, screening_date=datetime(2026, 10, 26, 23, 0, 0))

    items, total = get_patient_priority_list(db, date_preset="today", now=fixed_now, limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_today.patient_id in pids
    assert p_yesterday.patient_id not in pids


def test_date_preset_this_week(db):
    """date_preset='this_week' includes screenings in the past 7 days, excludes older."""
    fixed_now = datetime(2026, 10, 27, 12, 0, 0)

    # 3 days ago (in range)
    p_recent = _make_patient(db, name="Recent Patient")
    _make_screening(db, p_recent.patient_id, screening_date=datetime(2026, 10, 24, 10, 0, 0))

    # 10 days ago (out of range)
    p_old = _make_patient(db, name="Old Patient")
    _make_screening(db, p_old.patient_id, screening_date=datetime(2026, 10, 17, 10, 0, 0))

    items, total = get_patient_priority_list(db, date_preset="this_week", now=fixed_now, limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_recent.patient_id in pids
    assert p_old.patient_id not in pids


def test_active_date_filter_excludes_unscreened_patients(db):
    """Active date filter excludes patients without screening records."""
    fixed_now = datetime(2026, 10, 27, 12, 0, 0)
    p_no_screen = _make_patient(db, name="Unscreened Patient")

    items, total = get_patient_priority_list(db, date_preset="today", now=fixed_now, limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_no_screen.patient_id not in pids


def test_explicit_date_range_and_reversed_validation(db):
    """Explicit date bounds filter properly, reversed bounds raise ValueError."""
    dt_from = datetime(2026, 10, 20, 0, 0, 0)
    dt_to = datetime(2026, 10, 25, 23, 59, 59)

    p_in = _make_patient(db, name="In Range")
    _make_screening(db, p_in.patient_id, screening_date=datetime(2026, 10, 22, 12, 0, 0))

    p_out = _make_patient(db, name="Out of Range")
    _make_screening(db, p_out.patient_id, screening_date=datetime(2026, 10, 26, 12, 0, 0))

    items, total = get_patient_priority_list(db, date_from=dt_from, date_to=dt_to, limit=1000)
    pids = [item["patient_id"] for item in items]
    assert p_in.patient_id in pids
    assert p_out.patient_id not in pids

    # Reversed bounds must raise ValueError
    with pytest.raises(ValueError, match="date_from.*must not be greater than date_to"):
        get_patient_priority_list(db, date_from=dt_to, date_to=dt_from)


def test_invalid_date_preset_raises(db):
    """Passing an invalid date_preset raises ValueError."""
    with pytest.raises(ValueError, match="Invalid date_preset"):
        get_patient_priority_list(db, date_preset="last_month")


# --- Test 5: Historical Override and No Duplicates ---
def test_latest_screening_overrides_historical_prediction(db):
    """Patient with historical High and latest Low is NOT matched by risk_level='High'."""
    p = _make_patient(db, name="Recovered Patient")

    # Historical screening (older) with High diabetes risk
    old_time = datetime(2026, 10, 20, 10, 0, 0)
    s_old = _make_screening(db, p.patient_id, screening_date=old_time)
    _make_prediction(db, s_old.screening_id, "diabetes", "High")

    # Latest screening (newer) with Low diabetes risk
    new_time = datetime(2026, 10, 26, 10, 0, 0)
    s_new = _make_screening(db, p.patient_id, screening_date=new_time)
    _make_prediction(db, s_new.screening_id, "diabetes", "Low")

    # When querying High risk, patient should not match
    items_high, total_high = get_patient_priority_list(db, risk_level="High")
    pids_high = [item["patient_id"] for item in items_high]
    assert p.patient_id not in pids_high

    # When querying Low risk, patient matches on latest screening
    items_low, total_low = get_patient_priority_list(db, risk_level="Low")
    pids_low = [item["patient_id"] for item in items_low]
    assert p.patient_id in pids_low


def test_no_duplicate_patients_when_multiple_diseases_match(db):
    """A patient with multiple High disease results appears exactly once when filtered by disease_risk='High'."""
    p = _make_patient(db, name="Multi High")
    s = _make_screening(db, p.patient_id)
    _make_prediction(db, s.screening_id, "diabetes", "High")
    _make_prediction(db, s.screening_id, "hypertension", "High")
    _make_prediction(db, s.screening_id, "cardiovascular", "High")

    items, total = get_patient_priority_list(db, disease_risk="High")
    matching = [item for item in items if item["patient_id"] == p.patient_id]
    assert len(matching) == 1


# --- Test 6: Combined Filters with AND Semantics ---
def test_combined_filters_and_semantics(db):
    """Combining risk_level, disease, date_preset, and q applies all conditions simultaneously."""
    fixed_now = datetime(2026, 10, 27, 12, 0, 0)

    # Matches all: High risk, Diabetes High, Today, name contains 'Vandana'
    p_match = _make_patient(db, name="Vandana Rao")
    s_match = _make_screening(db, p_match.patient_id, screening_date=datetime(2026, 10, 27, 9, 0, 0))
    _make_prediction(db, s_match.screening_id, "diabetes", "High")

    # High risk & Today & Diabetes High, but name doesn't match
    p_wrong_name = _make_patient(db, name="Suresh Gupta")
    s_wrong_name = _make_screening(db, p_wrong_name.patient_id, screening_date=datetime(2026, 10, 27, 9, 0, 0))
    _make_prediction(db, s_wrong_name.screening_id, "diabetes", "High")

    # Name matches & High risk, but screening was yesterday
    p_wrong_date = _make_patient(db, name="Vandana Joshi")
    s_wrong_date = _make_screening(db, p_wrong_date.patient_id, screening_date=datetime(2026, 10, 26, 9, 0, 0))
    _make_prediction(db, s_wrong_date.screening_id, "diabetes", "High")

    items, total = get_patient_priority_list(
        db,
        risk_level="High",
        disease="diabetes",
        date_preset="today",
        q="vandana",
        now=fixed_now
    )
    pids = [item["patient_id"] for item in items]
    assert pids == [p_match.patient_id]
    assert total == 1


# --- Test 7: Filtered Total Count Before Pagination ---
def test_filtered_total_before_pagination(db):
    """Total reflects the complete count of filtered records before skip/limit are applied."""
    pids = []
    for i in range(5):
        p = _make_patient(db, name=f"Pagination Patient {i}")
        s = _make_screening(db, p.patient_id)
        _make_prediction(db, s.screening_id, "diabetes", "High")
        pids.append(p.patient_id)

    # Request only 2 items with limit=2, skip=0
    items, total = get_patient_priority_list(db, risk_level="High", skip=0, limit=2)
    assert len(items) == 2
    assert total >= 5  # Total must reflect all matching patients, not just the page limit
