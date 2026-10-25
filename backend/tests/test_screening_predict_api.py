"""
Task 7: POST /api/screenings/{screening_id}/predict
Uses an in-memory SQLite DB through a get_db override (the dev database file is never touched) and
creates patients/screenings through the existing endpoints.
"""
import datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import security
from app.db.database import Base, get_db
from app.main import app
from app.models import Prediction, Screening, User
from app.routers import predict as predict_module
from app.routers import screening_predict
from app.schemas.prediction import PredictionResponse

CARD_KEYS = {"diseaseName", "riskLevel", "probability", "probabilityLabel", "method", "factors", "recommendation"}
META_KEYS = {"screeningId", "estimatedFields", "assumptions", "warnings", "reportedHistory", "modelVersion", "predictedAt"}
DISEASES = {"hypertension", "diabetes", "cardiovascular"}

SCREENING = {
    "age": 55, "gender": "female", "smoking_history": "never", "alcohol_use": "never",
    "physical_activity": "low", "systolic_bp": 150.0, "diastolic_bp": 92.0, "blood_glucose": 120.0,
    "height": 160.0, "weight": 72.0, "bmi": 28.1,
    "family_history_diabetes": "no", "family_history_hypertension": "no", "family_history_heart_disease": "no",
    "prev_diabetes": "no", "prev_hypertension": "no", "prev_cvd": "no", "on_bp_medication": "no",
}


@pytest.fixture(scope="module")
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override
    db = Session()
    pw = security.get_password_hash("pw")
    db.add_all([User(user_id="A1", name="Asha", username="asha", password_hash=pw, role="ASHA"),
                User(user_id="S1", name="Sup", username="sup", password_hash=pw, role="SUPERVISOR"),
                User(user_id="X1", name="Gone", username="gone", password_hash=pw, role="ASHA", is_active=False)])
    db.commit()
    db.close()
    client = TestClient(app)

    def token(username):
        r = client.post("/api/auth/login", json={"username": username, "password": "pw"})
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['access_token']}"}

    headers = {"asha": token("asha"), "sup": token("sup"),
               "gone": {"Authorization": "Bearer " + security.create_access_token(
                   {"user_id": "X1", "username": "gone", "role": "ASHA"})}}
    pid = client.post("/api/patients", json={"name": "Test Person", "age": 55, "gender": "female"},
                      headers=headers["asha"]).json()["patient_id"]
    yield SimpleNamespace(client=client, Session=Session, headers=headers, patient_id=pid)
    app.dependency_overrides.pop(get_db, None)
    engine.dispose()


def make_screening(env, **over):
    body = {**SCREENING, **over, "patient_id": env.patient_id}
    body = {k: v for k, v in body.items() if v is not None}
    r = env.client.post("/api/screenings", json=body, headers=env.headers["asha"])
    assert r.status_code == 201, r.text
    return r.json()["screening_id"]


def rows(env, sid):
    db = env.Session()
    try:
        return [(p.prediction_id, p.disease, p.risk_level, p.probability, p.contributing_factors, p.model_version,
                 p.created_at) for p in db.query(Prediction).filter(Prediction.screening_id == sid)
                .order_by(Prediction.disease).all()]
    finally:
        db.close()


def predict(env, sid, who="asha"):
    return env.client.post(f"/api/screenings/{sid}/predict", headers=env.headers[who])


# ---- auth / lookup ----------------------------------------------------------------------------

def test_route_registered_once():
    paths = app.openapi()["paths"]
    assert list(paths["/api/screenings/{screening_id}/predict"]) == ["post"]
    # her screenings routes are untouched
    assert set(paths["/api/screenings"]) == {"post"} and set(paths["/api/screenings/{screening_id}"]) == {"get"}


def test_no_token_rejected(env):
    sid = make_screening(env)
    r = env.client.post(f"/api/screenings/{sid}/predict")
    assert r.status_code in (401, 403)  # her HTTPBearer scheme decides which
    assert rows(env, sid) == []


def test_bad_token_401(env):
    sid = make_screening(env)
    r = env.client.post(f"/api/screenings/{sid}/predict", headers={"Authorization": "Bearer nope"})
    assert r.status_code == 401


def test_inactive_user_403(env):
    sid = make_screening(env)
    assert predict(env, sid, "gone").status_code == 403
    assert rows(env, sid) == []


def test_unknown_screening_404(env):
    r = predict(env, "S-does-not-exist")
    assert r.status_code == 404


def test_supervisor_allowed_like_her_get_screening(env):
    sid = make_screening(env)
    # same rule as GET /api/screenings/{id}: any authenticated active user
    assert env.client.get(f"/api/screenings/{sid}", headers=env.headers["sup"]).status_code == 200
    assert predict(env, sid, "sup").status_code == 200


# ---- happy path -------------------------------------------------------------------------------

def test_happy_path_response_and_rows(env):
    sid = make_screening(env)
    r = predict(env, sid)
    assert r.status_code == 200, r.text
    data = r.json()
    assert set(data) == {"hypertension", "diabetes", "cvd", "meta"}
    for k in ("hypertension", "diabetes", "cvd"):
        assert set(data[k]) == CARD_KEYS
    assert data["hypertension"]["probability"] is None and data["hypertension"]["method"] == "rule"
    assert data["hypertension"]["riskLevel"] == "High"  # 150/92
    assert set(data["meta"]) == META_KEYS
    meta = data["meta"]
    assert meta["screeningId"] == sid and meta["modelVersion"] == "2.0.0"
    assert datetime.datetime.fromisoformat(meta["predictedAt"].replace("Z", "+00:00")).tzinfo is not None
    # height/weight/bmi all given -> bmi not computed; heart_rate is not on her form -> estimated
    assert [e["field"] for e in meta["estimatedFields"]] == ["heart_rate"]
    assert set(meta["estimatedFields"][0]) == {"field", "value", "reason"}

    saved = rows(env, sid)
    assert [s[1] for s in saved] == sorted(DISEASES)
    by_disease = {s[1]: s for s in saved}
    for key, disease in (("hypertension", "hypertension"), ("diabetes", "diabetes"), ("cvd", "cardiovascular")):
        _, _, risk, prob, factors, version, _ = by_disease[disease]
        card = data[key]
        assert risk == card["riskLevel"] and risk in ("Low", "Medium", "High")
        assert prob == card["probability"]
        assert factors == ", ".join(card["factors"])
        assert all(", " not in f for f in card["factors"])  # keeps the comma-separated text unambiguous
        assert version == ("rule" if key == "hypertension" else "2.0.0")
    assert by_disease["hypertension"][3] is None

    # every row validates against her response schema, and shows up in her GET /screenings/{id}
    db = env.Session()
    try:
        for p in db.query(Prediction).filter(Prediction.screening_id == sid):
            PredictionResponse.model_validate(p)
    finally:
        db.close()
    got = env.client.get(f"/api/screenings/{sid}", headers=env.headers["asha"]).json()
    assert len(got["predictions"]) == 3


def test_screening_row_not_modified(env):
    sid = make_screening(env)
    db = env.Session()
    before = {c.name: getattr(db.query(Screening).filter_by(screening_id=sid).one(), c.name)
              for c in Screening.__table__.columns}
    db.close()
    predict(env, sid)
    db = env.Session()
    after = {c.name: getattr(db.query(Screening).filter_by(screening_id=sid).one(), c.name)
             for c in Screening.__table__.columns}
    db.close()
    assert before == after


def test_bmi_computed_and_assumptions_reported(env):
    sid = make_screening(env, bmi=None, smoking_history="current")
    meta = predict(env, sid).json()["meta"]
    fields = {e["field"]: e["value"] for e in meta["estimatedFields"]}
    assert fields == {"bmi_computed": 28.1, "heart_rate": 75.0, "cigarettes_per_day": 20.0}


def test_age_warning_in_meta(env):
    sid = make_screening(env, age=25)
    meta = predict(env, sid).json()["meta"]
    assert any(w.startswith("age_outside_training_range") for w in meta["warnings"])


# ---- recompute --------------------------------------------------------------------------------

def test_second_call_replaces_rows(env):
    sid = make_screening(env)
    first = predict(env, sid).json()
    rows1 = rows(env, sid)
    # change the stored screening (as an edit would), then recompute
    db = env.Session()
    s = db.query(Screening).filter_by(screening_id=sid).one()
    s.blood_glucose = 260.0
    s.systolic_bp = 118.0
    s.diastolic_bp = 76.0
    db.commit()
    db.close()
    second = predict(env, sid).json()
    rows2 = rows(env, sid)
    assert len(rows1) == len(rows2) == 3
    assert {r[0] for r in rows1}.isdisjoint({r[0] for r in rows2})
    assert second["diabetes"]["probability"] > first["diabetes"]["probability"]
    assert second["hypertension"]["riskLevel"] == "Low" and first["hypertension"]["riskLevel"] == "High"
    by = {r[1]: r for r in rows2}
    assert by["diabetes"][3] == second["diabetes"]["probability"]
    assert by["hypertension"][2] == "Low"


def test_failed_save_keeps_old_rows(env, monkeypatch):
    sid = make_screening(env)
    predict(env, sid)
    before = rows(env, sid)
    assert len(before) == 3

    class SameId:  # every new row gets the same prediction_id -> unique constraint fails on commit
        hex = "deadbeefdeadbeef"

    monkeypatch.setattr(screening_predict.uuid, "uuid4", lambda: SameId())
    r = predict(env, sid)
    assert r.status_code == 500 and r.json()["detail"]["code"] == "save_failed"
    assert rows(env, sid) == before  # old three rows untouched, not 0 / 2 / 6


def test_failed_first_save_leaves_zero_rows(env, monkeypatch):
    sid = make_screening(env)

    class SameId:
        hex = "cafebabecafebabe"

    monkeypatch.setattr(screening_predict.uuid, "uuid4", lambda: SameId())
    assert predict(env, sid).status_code == 500
    assert rows(env, sid) == []


# ---- bad data ---------------------------------------------------------------------------------

def test_missing_fields_422_nothing_saved(env):
    sid = make_screening(env, age=None, gender=None, systolic_bp=None, blood_glucose=None)
    r = predict(env, sid)
    assert r.status_code == 422
    d = r.json()["detail"]
    assert d["code"] == "missing_fields"
    assert set(d["fields"]) == {"age", "gender", "systolic_bp", "blood_glucose"}
    assert rows(env, sid) == []


def test_under_18_422_nothing_saved(env):
    sid = make_screening(env, age=15)
    r = predict(env, sid)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "not_eligible_age"
    assert rows(env, sid) == []


def test_age_18_ok(env):
    sid = make_screening(env, age=18)
    assert predict(env, sid).status_code == 200


def test_implausible_values_422_not_500(env):
    sid = make_screening(env, systolic_bp=900.0)
    r = predict(env, sid)
    assert r.status_code == 422
    d = r.json()["detail"]
    assert d["code"] == "invalid_values" and "systolic_bp" in d["fields"]
    assert rows(env, sid) == []


def test_predictor_value_error_becomes_422(env, monkeypatch):
    class Boom:
        diabetes_model = None

        def predict(self, *a, **k):
            raise ValueError("bad thing")

    monkeypatch.setattr(predict_module, "get_predictor", lambda: Boom())
    sid = make_screening(env)
    r = predict(env, sid)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "invalid_values"
    assert rows(env, sid) == []


# ---- probabilityLabel -------------------------------------------------------------------------

@pytest.mark.parametrize("p,label", [(0.0, "<1%"), (0.9, "<1%"), (1.0, "1%"), (23.4, "23%"), (23.5, "24%"),
                                     (99.0, "99%"), (99.1, ">99%"), (100.0, ">99%"), (None, None)])
def test_probability_label(p, label):
    assert predict_module.probability_label(p) == label


def test_saturated_probabilities_get_labels_on_cards():
    raw = {"hypertension_rule_result": 0,
           "derived_inputs": {"hypertension": 0, "prevalentHyp": 0, "diabetes_flag_for_cvd": 0},
           "diabetes": {"model_probability": 0.0, "risk_band": "Low", "shap_explanations": []},
           "cvd": {"model_probability": 1.0, "risk_band": "High", "shap_explanations": []}}
    clinical = {"sysBP": 120.0, "diaBP": 80.0}
    cards = predict_module.build_result_cards(clinical, raw)
    assert cards["diabetes"]["probability"] == 0.0 and cards["diabetes"]["probabilityLabel"] == "<1%"
    assert cards["cvd"]["probability"] == 100.0 and cards["cvd"]["probabilityLabel"] == ">99%"
    assert cards["hypertension"]["probabilityLabel"] is None


# ---- reported history (Task 7b) ---------------------------------------------------------------

def test_reported_history_in_meta_and_results_identical(env):
    plain = predict(env, make_screening(env, prev_diabetes="no", prev_hypertension="no")).json()
    sid = make_screening(env, prev_diabetes="yes", prev_hypertension="yes")
    flagged = predict(env, sid).json()
    assert plain["meta"]["reportedHistory"] == {"diabetes": False, "hypertension": False, "cvd": False,
                                                "onBpMedication": False}
    assert flagged["meta"]["reportedHistory"] == {"diabetes": True, "hypertension": True, "cvd": False,
                                                  "onBpMedication": False}
    assert {"reported_prior_diabetes", "reported_prior_hypertension"} <= set(flagged["meta"]["warnings"])
    assert not any(w.startswith("reported_") for w in plain["meta"]["warnings"])
    for k in ("hypertension", "diabetes", "cvd"):  # cards identical: same bands, probabilities, factors
        assert plain[k] == flagged[k]
    key = lambda rs: [r[1:6] for r in rs]  # everything but id, timestamp
    assert key(rows(env, sid))[0:3] == key(rows(env, plain["meta"]["screeningId"]))[0:3]


def test_bp_medication_and_cvd_history_flags(env):
    sid = make_screening(env, on_bp_medication="yes", prev_cvd="yes")
    meta = predict(env, sid).json()["meta"]
    assert meta["reportedHistory"] == {"diabetes": False, "hypertension": False, "cvd": True, "onBpMedication": True}
    assert {"reported_prior_cvd", "on_bp_medication"} <= set(meta["warnings"])
