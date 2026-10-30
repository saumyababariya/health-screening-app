"""
Unit and Integration Tests for Week 8 Step 1A: Backend Patient Priority List

Covers:
- Canonical high-risk patient rule and distinct patient count in overview.
- Single patient with multiple High disease results counted once.
- Historical High screening with latest Low screening not counted as High.
- Latest screening selection when timestamps differ.
- Deterministic tie-breaker for identical or missing timestamps using database primary key.
- Deterministic ordering: High -> Medium -> Low -> Unassessed.
- Patients with no screenings or incomplete predictions.
- Correct disease-specific risk levels in response.
- No duplicate patient entries.
- Pagination (skip/limit) and total count.
- Authorization: Supervisor (200), Unauthenticated (401), ASHA (403).
- Existing dashboard overview response shape compatibility.
"""

import uuid
from datetime import datetime, timedelta, timezone
import pytest
from app.models import Patient, Screening, Prediction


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


def test_supervisor_can_access_patients_endpoint(client, sup_headers):
    """GET /api/dashboard/patients returns 200 for supervisor."""
    res = client.get("/api/dashboard/patients", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert "total" in data
    assert "skip" in data
    assert "limit" in data
    assert "patients" in data
    assert isinstance(data["patients"], list)


def test_unauthenticated_cannot_access_patients_endpoint(client):
    """GET /api/dashboard/patients returns 401 without auth credentials."""
    res = client.get("/api/dashboard/patients")
    assert res.status_code == 401


def test_asha_cannot_access_patients_endpoint(client, asha_headers):
    """GET /api/dashboard/patients returns 403 for ASHA role."""
    res = client.get("/api/dashboard/patients", headers=asha_headers)
    assert res.status_code == 403


def test_single_patient_multiple_high_predictions_counts_as_one(client, sup_headers, db):
    """
    One patient with multiple High disease results (diabetes, hypertension, cvd)
    must count as exactly 1 High-risk patient in overview and priority list.
    """
    # Baseline overview
    res_before = client.get("/api/dashboard/overview", headers=sup_headers)
    assert res_before.status_code == 200
    baseline_high = res_before.json()["high_screening_risk"]

    p = _make_patient(db, name="Multi High Patient")
    s = _make_screening(db, p.patient_id)
    _make_prediction(db, s.screening_id, "hypertension", "High")
    _make_prediction(db, s.screening_id, "diabetes", "High")
    _make_prediction(db, s.screening_id, "cardiovascular", "High")

    # Overview check: exactly +1 high risk patient
    res_after = client.get("/api/dashboard/overview", headers=sup_headers)
    assert res_after.status_code == 200
    assert res_after.json()["high_screening_risk"] == baseline_high + 1

    # Patients list check
    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    patients = [item for item in res.json()["patients"] if item["patient_id"] == p.patient_id]
    assert len(patients) == 1
    assert patients[0]["overall_risk_level"] == "High"
    assert patients[0]["has_prediction"] is True
    assert patients[0]["disease_risks"]["hypertension"] == "High"
    assert patients[0]["disease_risks"]["diabetes"] == "High"
    assert patients[0]["disease_risks"]["cardiovascular"] == "High"


def test_historical_high_latest_low_not_counted_as_high(client, sup_headers, db):
    """
    A patient whose old screening had High risk, but whose latest screening is Low,
    must NOT be counted as High risk in overview or priority list.
    """
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    res_before = client.get("/api/dashboard/overview", headers=sup_headers)
    baseline_high = res_before.json()["high_screening_risk"]

    p = _make_patient(db, name="Historical High Patient")
    
    # Old screening (10 days ago) with High risk
    old_date = now - timedelta(days=10)
    s_old = _make_screening(db, p.patient_id, screening_date=old_date)
    _make_prediction(db, s_old.screening_id, "hypertension", "High")
    _make_prediction(db, s_old.screening_id, "diabetes", "High")

    # Latest screening (1 day ago) with Low risk
    new_date = now - timedelta(days=1)
    s_new = _make_screening(db, p.patient_id, screening_date=new_date)
    _make_prediction(db, s_new.screening_id, "hypertension", "Low")
    _make_prediction(db, s_new.screening_id, "diabetes", "Low")
    _make_prediction(db, s_new.screening_id, "cardiovascular", "Low")

    # Overview check: should NOT increase high risk count
    res_after = client.get("/api/dashboard/overview", headers=sup_headers)
    assert res_after.json()["high_screening_risk"] == baseline_high

    # Priority list check: latest screening is Low, overall is Low
    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    patients = [item for item in res.json()["patients"] if item["patient_id"] == p.patient_id]
    assert len(patients) == 1
    item = patients[0]
    assert item["latest_screening_id"] == s_new.screening_id
    assert item["overall_risk_level"] == "Low"
    assert item["disease_risks"]["hypertension"] == "Low"
    assert item["disease_risks"]["diabetes"] == "Low"


def test_multiple_historical_screenings_produce_single_priority_entry(client, sup_headers, db):
    """Multiple historical screenings for one patient produce exactly one entry."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    p = _make_patient(db, name="Repeat Screened Patient")
    for d in [30, 20, 10]:
        s = _make_screening(db, p.patient_id, screening_date=now - timedelta(days=d))
        _make_prediction(db, s.screening_id, "hypertension", "Medium")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    matching = [x for x in res.json()["patients"] if x["patient_id"] == p.patient_id]
    assert len(matching) == 1


def test_latest_screening_selection_different_timestamps(client, sup_headers, db):
    """Selection correctly selects the latest screening when timestamps differ."""
    p = _make_patient(db, name="Timestamp Test Patient")
    d1 = datetime(2025, 1, 1, 10, 0, 0)
    d2 = datetime(2025, 3, 1, 10, 0, 0)
    s1 = _make_screening(db, p.patient_id, screening_date=d1)
    s2 = _make_screening(db, p.patient_id, screening_date=d2)
    _make_prediction(db, s1.screening_id, "diabetes", "High")
    _make_prediction(db, s2.screening_id, "diabetes", "Medium")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    item = next(x for x in res.json()["patients"] if x["patient_id"] == p.patient_id)
    assert item["latest_screening_id"] == s2.screening_id
    assert item["overall_risk_level"] == "Medium"


def test_deterministic_tie_breaker_for_identical_timestamps(client, sup_headers, db):
    """
    When screening timestamps are identical, deterministic tie-breaking picks
    the screening with the higher primary key id.
    """
    p = _make_patient(db, name="Tied Timestamp Patient")
    tied_date = datetime(2025, 6, 1, 12, 0, 0)
    s1 = _make_screening(db, p.patient_id, screening_date=tied_date)
    s2 = _make_screening(db, p.patient_id, screening_date=tied_date)
    assert s2.id > s1.id
    _make_prediction(db, s1.screening_id, "hypertension", "Low")
    _make_prediction(db, s2.screening_id, "hypertension", "High")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    item = next(x for x in res.json()["patients"] if x["patient_id"] == p.patient_id)
    assert item["latest_screening_id"] == s2.screening_id
    assert item["overall_risk_level"] == "High"


def test_stable_risk_priority_ordering(client, sup_headers, db):
    """
    Patients must be ordered strictly by risk category:
    1. High
    2. Medium
    3. Low
    4. Unassessed
    """
    prefix = uuid.uuid4().hex[:4]
    
    p_high = _make_patient(db, patient_id=f"P-H-{prefix}", name="High Patient")
    s_h = _make_screening(db, p_high.patient_id, screening_date=datetime(2025, 5, 1))
    _make_prediction(db, s_h.screening_id, "hypertension", "High")

    p_med = _make_patient(db, patient_id=f"P-M-{prefix}", name="Med Patient")
    s_m = _make_screening(db, p_med.patient_id, screening_date=datetime(2025, 5, 2))
    _make_prediction(db, s_m.screening_id, "hypertension", "Medium")

    p_low = _make_patient(db, patient_id=f"P-L-{prefix}", name="Low Patient")
    s_l = _make_screening(db, p_low.patient_id, screening_date=datetime(2025, 5, 3))
    _make_prediction(db, s_l.screening_id, "hypertension", "Low")

    p_un = _make_patient(db, patient_id=f"P-U-{prefix}", name="Unassessed Patient")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    items = res.json()["patients"]
    
    target_ids = [p_high.patient_id, p_med.patient_id, p_low.patient_id, p_un.patient_id]
    cohort = [x for x in items if x["patient_id"] in target_ids]
    
    assert len(cohort) == 4
    assert cohort[0]["patient_id"] == p_high.patient_id
    assert cohort[0]["overall_risk_level"] == "High"
    assert cohort[1]["patient_id"] == p_med.patient_id
    assert cohort[1]["overall_risk_level"] == "Medium"
    assert cohort[2]["patient_id"] == p_low.patient_id
    assert cohort[2]["overall_risk_level"] == "Low"
    assert cohort[3]["patient_id"] == p_un.patient_id
    assert cohort[3]["overall_risk_level"] == "Unassessed"


def test_patient_with_no_predictions_or_no_screening(client, sup_headers, db):
    """
    Patients with no screenings or screenings without predictions are documented as Unassessed.
    """
    p_noscreen = _make_patient(db, name="No Screening Patient")
    
    p_nopred = _make_patient(db, name="Pediatric Patient", age=12)
    s_nopred = _make_screening(db, p_nopred.patient_id, age=12)

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    patients_map = {x["patient_id"]: x for x in res.json()["patients"]}

    item1 = patients_map[p_noscreen.patient_id]
    assert item1["latest_screening_id"] is None
    assert item1["latest_screening_date"] is None
    assert item1["overall_risk_level"] == "Unassessed"
    assert item1["has_prediction"] is False
    assert item1["disease_risks"]["diabetes"] is None

    item2 = patients_map[p_nopred.patient_id]
    assert item2["latest_screening_id"] == s_nopred.screening_id
    assert item2["latest_screening_date"] is not None
    assert item2["overall_risk_level"] == "Unassessed"
    assert item2["has_prediction"] is False
    assert item2["disease_risks"]["hypertension"] is None


def test_disease_specific_risk_levels_in_response(client, sup_headers, db):
    """Per-disease risk levels are accurately reported."""
    p = _make_patient(db, name="Disease Specific Patient")
    s = _make_screening(db, p.patient_id)
    _make_prediction(db, s.screening_id, "hypertension", "Medium")
    _make_prediction(db, s.screening_id, "diabetes", "Low")
    _make_prediction(db, s.screening_id, "cardiovascular", "High")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    item = next(x for x in res.json()["patients"] if x["patient_id"] == p.patient_id)
    assert item["disease_risks"]["hypertension"] == "Medium"
    assert item["disease_risks"]["diabetes"] == "Low"
    assert item["disease_risks"]["cardiovascular"] == "High"
    assert item["overall_risk_level"] == "High"


def test_no_duplicate_patient_entries(client, sup_headers, db):
    """
    Even with duplicate predictions, multiple screenings, and multiple diseases,
    each patient produces at most one entry.
    """
    p = _make_patient(db, name="Duplicate Defense Patient")
    s = _make_screening(db, p.patient_id)
    _make_prediction(db, s.screening_id, "hypertension", "High")
    _make_prediction(db, s.screening_id, "hypertension", "High")
    _make_prediction(db, s.screening_id, "diabetes", "Medium")
    _make_prediction(db, s.screening_id, "diabetes", "Medium")

    res = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res.status_code == 200
    ids = [x["patient_id"] for x in res.json()["patients"]]
    assert ids.count(p.patient_id) == 1


def test_pagination_skip_and_limit(client, sup_headers):
    """Pagination parameters skip and limit return slices accurately."""
    res_all = client.get("/api/dashboard/patients?limit=100", headers=sup_headers)
    assert res_all.status_code == 200
    total = res_all.json()["total"]
    all_patients = res_all.json()["patients"]

    if total >= 3:
        res_page = client.get("/api/dashboard/patients?skip=1&limit=2", headers=sup_headers)
        assert res_page.status_code == 200
        page_data = res_page.json()
        assert page_data["total"] == total
        assert page_data["skip"] == 1
        assert page_data["limit"] == 2
        assert len(page_data["patients"]) == 2
        assert page_data["patients"][0]["patient_id"] == all_patients[1]["patient_id"]
        assert page_data["patients"][1]["patient_id"] == all_patients[2]["patient_id"]


def test_dashboard_overview_response_compatibility(client, sup_headers):
    """GET /api/dashboard/overview maintains existing response shape and types."""
    res = client.get("/api/dashboard/overview", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data["patients_screened"], int)
    assert isinstance(data["high_screening_risk"], int)
    assert isinstance(data["followups_pending"], int)
    assert isinstance(data["pending_sync"], int)
    assert isinstance(data["recent_screenings"], list)
    if data["recent_screenings"]:
        rec = data["recent_screenings"][0]
        assert "screening_id" in rec
        assert "patient_id" in rec
        assert "asha_user_id" in rec
        assert "screening_date" in rec


# ==============================================================================
# Week 8 — Step 3C: Focused Patient Filter API Tests
# ==============================================================================

def test_api_filter_backward_compatible_no_params(client, sup_headers):
    """Calling /api/dashboard/patients with no filter parameters returns 200 with standard schema."""
    res = client.get("/api/dashboard/patients", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert "total" in data
    assert "skip" in data
    assert "limit" in data
    assert "patients" in data


def test_api_filter_each_risk_level_including_unassessed(client, sup_headers, db):
    """Querying each risk_level returns only matching records, and invalid returns 422."""
    p_high = _make_patient(db, name="API High Risk")
    s_h = _make_screening(db, p_high.patient_id)
    _make_prediction(db, s_h.screening_id, "diabetes", "High")

    p_unassessed = _make_patient(db, name="API Unassessed Risk")

    # High
    res_high = client.get("/api/dashboard/patients?risk_level=High&limit=100", headers=sup_headers)
    assert res_high.status_code == 200
    high_items = res_high.json()["patients"]
    assert any(x["patient_id"] == p_high.patient_id for x in high_items)
    for x in high_items:
        assert x["overall_risk_level"] == "High"

    # Unassessed
    res_un = client.get("/api/dashboard/patients?risk_level=Unassessed&limit=100", headers=sup_headers)
    assert res_un.status_code == 200
    un_items = res_un.json()["patients"]
    assert any(x["patient_id"] == p_unassessed.patient_id for x in un_items)
    for x in un_items:
        assert x["overall_risk_level"] == "Unassessed"

    # Invalid risk level produces 422
    res_inv = client.get("/api/dashboard/patients?risk_level=Extreme", headers=sup_headers)
    assert res_inv.status_code == 422


def test_api_filter_each_disease(client, sup_headers, db):
    """Querying each supported disease returns patients screened for that disease, invalid returns 422."""
    p_diab = _make_patient(db, name="API Diab Only")
    s_d = _make_screening(db, p_diab.patient_id)
    _make_prediction(db, s_d.screening_id, "diabetes", "Medium")

    p_cvd = _make_patient(db, name="API CVD Only")
    s_c = _make_screening(db, p_cvd.patient_id)
    _make_prediction(db, s_c.screening_id, "cardiovascular", "Low")

    # Diabetes
    res_d = client.get("/api/dashboard/patients?disease=diabetes&limit=100", headers=sup_headers)
    assert res_d.status_code == 200
    d_pids = [x["patient_id"] for x in res_d.json()["patients"]]
    assert p_diab.patient_id in d_pids
    assert p_cvd.patient_id not in d_pids

    # Cardiovascular
    res_c = client.get("/api/dashboard/patients?disease=cardiovascular&limit=100", headers=sup_headers)
    assert res_c.status_code == 200
    c_pids = [x["patient_id"] for x in res_c.json()["patients"]]
    assert p_cvd.patient_id in c_pids
    assert p_diab.patient_id not in c_pids

    # Hypertension
    res_h = client.get("/api/dashboard/patients?disease=hypertension&limit=100", headers=sup_headers)
    assert res_h.status_code == 200

    # Invalid disease produces 422
    res_inv = client.get("/api/dashboard/patients?disease=asthma", headers=sup_headers)
    assert res_inv.status_code == 422


def test_api_filter_disease_combined_with_disease_risk(client, sup_headers, db):
    """disease combined with disease_risk matches only that specific condition and level."""
    p_dh = _make_patient(db, name="API Diab High Patient")
    s_dh = _make_screening(db, p_dh.patient_id)
    _make_prediction(db, s_dh.screening_id, "diabetes", "High")

    p_dl = _make_patient(db, name="API Diab Low Patient")
    s_dl = _make_screening(db, p_dl.patient_id)
    _make_prediction(db, s_dl.screening_id, "diabetes", "Low")

    res = client.get("/api/dashboard/patients?disease=diabetes&disease_risk=High&limit=100", headers=sup_headers)
    assert res.status_code == 200
    pids = [x["patient_id"] for x in res.json()["patients"]]
    assert p_dh.patient_id in pids
    assert p_dl.patient_id not in pids

    # Invalid disease_risk produces 422
    res_inv = client.get("/api/dashboard/patients?disease=diabetes&disease_risk=Critical", headers=sup_headers)
    assert res_inv.status_code == 422


def test_api_filter_disease_risk_without_disease(client, sup_headers, db):
    """disease_risk without disease matches if any disease on latest screening has that level."""
    p_htn_h = _make_patient(db, name="API HTN High Alone")
    s = _make_screening(db, p_htn_h.patient_id)
    _make_prediction(db, s.screening_id, "hypertension", "High")

    res = client.get("/api/dashboard/patients?disease_risk=High&limit=100", headers=sup_headers)
    assert res.status_code == 200
    pids = [x["patient_id"] for x in res.json()["patients"]]
    assert p_htn_h.patient_id in pids


def test_api_date_presets(client, sup_headers, db):
    """Verify date_preset=today, this_week, and all via API."""
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    # Today screening
    p_today = _make_patient(db, name="API Today Patient")
    _make_screening(db, p_today.patient_id, screening_date=now_utc)

    # Old screening (12 days ago)
    p_old = _make_patient(db, name="API Old Patient")
    _make_screening(db, p_old.patient_id, screening_date=now_utc - timedelta(days=12))

    # date_preset=today
    res_today = client.get("/api/dashboard/patients?date_preset=today&limit=100", headers=sup_headers)
    assert res_today.status_code == 200
    today_pids = [x["patient_id"] for x in res_today.json()["patients"]]
    assert p_today.patient_id in today_pids
    assert p_old.patient_id not in today_pids

    # date_preset=this_week includes today and recent, excludes 12 days ago
    res_week = client.get("/api/dashboard/patients?date_preset=this_week&limit=100", headers=sup_headers)
    assert res_week.status_code == 200
    week_pids = [x["patient_id"] for x in res_week.json()["patients"]]
    assert p_today.patient_id in week_pids
    assert p_old.patient_id not in week_pids

    # date_preset=all includes both
    res_all = client.get("/api/dashboard/patients?date_preset=all&limit=100", headers=sup_headers)
    assert res_all.status_code == 200
    all_pids = [x["patient_id"] for x in res_all.json()["patients"]]
    assert p_today.patient_id in all_pids
    assert p_old.patient_id in all_pids

    # Invalid preset produces 422
    res_inv = client.get("/api/dashboard/patients?date_preset=yearly", headers=sup_headers)
    assert res_inv.status_code == 422


def test_api_explicit_date_range_and_reversed_bounds(client, sup_headers, db):
    """Explicit date bounds filter correctly; reversed bounds return HTTP 400."""
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    dt_from = (now_utc - timedelta(days=5)).isoformat()
    dt_to = (now_utc - timedelta(days=2)).isoformat()

    p_in = _make_patient(db, name="API In Window")
    _make_screening(db, p_in.patient_id, screening_date=now_utc - timedelta(days=3))

    p_out = _make_patient(db, name="API Out Window")
    _make_screening(db, p_out.patient_id, screening_date=now_utc)

    # Valid bounds
    res = client.get(f"/api/dashboard/patients?date_from={dt_from}&date_to={dt_to}&limit=100", headers=sup_headers)
    assert res.status_code == 200
    pids = [x["patient_id"] for x in res.json()["patients"]]
    assert p_in.patient_id in pids
    assert p_out.patient_id not in pids

    # Reversed bounds returns HTTP 400 with clear error detail
    res_rev = client.get(f"/api/dashboard/patients?date_from={dt_to}&date_to={dt_from}", headers=sup_headers)
    assert res_rev.status_code == 400
    assert "date_from" in res_rev.json()["detail"]


def test_api_search_patient_name_and_id(client, sup_headers, db):
    """Search by patient name, patient ID, case-insensitivity, and whitespace handling."""
    pid = f"P-APIS-{uuid.uuid4().hex[:4]}"
    p = _make_patient(db, patient_id=pid, name="Kavita Deshmukh")
    _make_screening(db, p.patient_id)

    # Search by partial name
    res_name = client.get("/api/dashboard/patients?q=deshmukh", headers=sup_headers)
    assert res_name.status_code == 200
    assert any(x["patient_id"] == p.patient_id for x in res_name.json()["patients"])

    # Search by ID
    res_id = client.get(f"/api/dashboard/patients?q={pid.lower()}", headers=sup_headers)
    assert res_id.status_code == 200
    assert any(x["patient_id"] == p.patient_id for x in res_id.json()["patients"])

    # Whitespace-only query is treated as no-op (does not fail or return empty)
    res_ws = client.get("/api/dashboard/patients?q=%20%20%20", headers=sup_headers)
    assert res_ws.status_code == 200
    assert res_ws.json()["total"] >= 1

    # No match query returns total=0 and empty list
    res_none = client.get("/api/dashboard/patients?q=DefinitelyNonExistent998877", headers=sup_headers)
    assert res_none.status_code == 200
    assert res_none.json()["total"] == 0
    assert res_none.json()["patients"] == []


def test_api_combined_filters_and_semantics(client, sup_headers, db):
    """Combining risk_level, disease, and q applies all conditions simultaneously."""
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    # Full match: High risk, diabetes, name contains Meera
    p_match = _make_patient(db, name="Meera Nambiar")
    s_m = _make_screening(db, p_match.patient_id, screening_date=now_utc)
    _make_prediction(db, s_m.screening_id, "diabetes", "High")

    # Name matches, but disease is CVD
    p_wrong_d = _make_patient(db, name="Meera Sen")
    s_w = _make_screening(db, p_wrong_d.patient_id, screening_date=now_utc)
    _make_prediction(db, s_w.screening_id, "cardiovascular", "High")

    res = client.get("/api/dashboard/patients?risk_level=High&disease=diabetes&q=meera", headers=sup_headers)
    assert res.status_code == 200
    pids = [x["patient_id"] for x in res.json()["patients"]]
    assert pids == [p_match.patient_id]
    assert res.json()["total"] == 1


def test_api_latest_screening_overrides_historical(client, sup_headers, db):
    """Latest screening overrides historical screening predictions in API results."""
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    p = _make_patient(db, name="API Historical Test")

    # Historical High screening
    s_old = _make_screening(db, p.patient_id, screening_date=now_utc - timedelta(days=10))
    _make_prediction(db, s_old.screening_id, "diabetes", "High")

    # Latest Low screening
    s_new = _make_screening(db, p.patient_id, screening_date=now_utc - timedelta(days=1))
    _make_prediction(db, s_new.screening_id, "diabetes", "Low")

    # Querying High risk should not return this patient
    res_h = client.get(f"/api/dashboard/patients?risk_level=High&q={p.patient_id}", headers=sup_headers)
    assert res_h.status_code == 200
    assert res_h.json()["total"] == 0

    # Querying Low risk returns this patient
    res_l = client.get(f"/api/dashboard/patients?risk_level=Low&q={p.patient_id}", headers=sup_headers)
    assert res_l.status_code == 200
    assert res_l.json()["total"] == 1
    assert res_l.json()["patients"][0]["patient_id"] == p.patient_id


def test_api_filtered_total_before_pagination(client, sup_headers, db):
    """Filtered total count reflects complete matches before skip/limit slicing."""
    unique_tag = f"Tag{uuid.uuid4().hex[:4]}"
    for i in range(4):
        p = _make_patient(db, name=f"Pagination {unique_tag} {i}")
        s = _make_screening(db, p.patient_id)
        _make_prediction(db, s.screening_id, "diabetes", "High")

    res = client.get(f"/api/dashboard/patients?q={unique_tag}&skip=0&limit=2", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert len(data["patients"]) == 2
    assert data["total"] == 4
    assert data["skip"] == 0
    assert data["limit"] == 2

