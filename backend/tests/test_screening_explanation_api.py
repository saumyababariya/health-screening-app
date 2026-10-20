"""
Task 9: GET /api/screenings/{screening_id}/explanation
In-memory SQLite through a get_db override (the dev database file is never touched); screenings are created
through the existing endpoints. The endpoint is read-only.
"""
import statistics
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core import security
from app.db.database import Base, get_db
from app.main import app
from app.models import Prediction, User
from app.routers import predict as predict_module
from app.routers.predict import _format_plain_language_factor
from app.services.screening_adapter import screening_to_intake

SCREENING = {
    "age": 55, "gender": "female", "smoking_history": "never", "alcohol_use": "never",
    "physical_activity": "low", "systolic_bp": 150.0, "diastolic_bp": 92.0, "blood_glucose": 120.0,
    "height": 160.0, "weight": 72.0, "bmi": 28.1,
    "family_history_diabetes": "no", "family_history_hypertension": "no", "family_history_heart_disease": "no",
    "prev_diabetes": "no", "prev_hypertension": "no", "prev_cvd": "no", "on_bp_medication": "no",
}
MODEL_KEYS = {"riskLevel", "probability", "probabilityLabel", "scoreSpace", "baseValue", "rawScore",
              "contributions", "remainder"}
CONTRIB_KEYS = {"feature", "label", "displayValue", "shap", "direction", "share", "estimated", "rank"}
META_KEYS = {"estimatedFields", "assumptions", "warnings", "reportedHistory", "modelVersion", "explanationVersion"}
# variants that give Medium and High cards for diabetes / CVD
VARIANTS = [{}, {"age": 70, "blood_glucose": 250.0, "bmi": 31.0, "on_bp_medication": "yes"},
            {"age": 58, "gender": "male", "smoking_history": "current",
             "systolic_bp": 168.0, "diastolic_bp": 102.0, "blood_glucose": 118.0, "bmi": 27.0},
            {"age": 50, "gender": "male", "blood_glucose": 160.0, "systolic_bp": 130.0, "diastolic_bp": 84.0},
            {"age": 65, "gender": "male", "blood_glucose": 190.0, "bmi": 33.0}]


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
    for _ in range(5):  # her screening-id generator can collide when two are created in the same instant
        r = env.client.post("/api/screenings", json=body, headers=env.headers["asha"])
        if r.status_code != 400:
            break
        time.sleep(0.05)
    assert r.status_code == 201, r.text
    return r.json()["screening_id"]


def rows(env, sid=None):
    db = env.Session()
    try:
        q = db.query(Prediction)
        if sid:
            q = q.filter(Prediction.screening_id == sid)
        return [(p.prediction_id, p.screening_id, p.disease, p.risk_level, p.probability, p.contributing_factors,
                 p.model_version, p.created_at) for p in q.order_by(Prediction.id).all()]
    finally:
        db.close()


def explain(env, sid, who="asha", **params):
    return env.client.get(f"/api/screenings/{sid}/explanation", headers=env.headers[who], params=params)


def predict(env, sid, who="asha"):
    return env.client.post(f"/api/screenings/{sid}/predict", headers=env.headers[who])


# ---- auth / lookup ----------------------------------------------------------------------------

def test_route_registered_get_only():
    assert list(app.openapi()["paths"]["/api/screenings/{screening_id}/explanation"]) == ["get"]


def test_no_token_401(env):
    sid = make_screening(env)
    r = env.client.get(f"/api/screenings/{sid}/explanation")
    assert r.status_code == 401
    assert env.client.get(f"/api/screenings/{sid}/explanation", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_inactive_user_403(env):
    assert explain(env, make_screening(env), "gone").status_code == 403


def test_unknown_screening_404(env):
    assert explain(env, "S-does-not-exist").status_code == 404


def test_supervisor_allowed_like_predict(env):
    sid = make_screening(env)
    assert explain(env, sid, "sup").status_code == 200 and predict(env, sid, "sup").status_code == 200


# ---- 422 shapes identical to predict --------------------------------------------------------------

@pytest.mark.parametrize("over,code", [
    ({"age": None, "gender": None, "systolic_bp": None, "blood_glucose": None}, "missing_fields"),
    ({"age": 15}, "not_eligible_age"),
    ({"systolic_bp": 900.0}, "invalid_values")])
def test_422_identical_to_predict(env, over, code):
    sid = make_screening(env, **over)
    p, e = predict(env, sid), explain(env, sid)
    assert p.status_code == e.status_code == 422
    assert e.json() == p.json() and e.json()["detail"]["code"] == code


def test_predictor_value_error_becomes_422(env, monkeypatch):
    class Boom:
        def explain_detail(self, *a, **k):
            raise ValueError("bad thing")

    monkeypatch.setattr(predict_module, "get_predictor", lambda: Boom())
    r = explain(env, make_screening(env))
    assert r.status_code == 422 and r.json()["detail"]["code"] == "invalid_values"


# ---- happy path / limit ------------------------------------------------------------------------

def test_happy_path_shape(env):
    sid = make_screening(env)
    r = explain(env, sid, limit=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert set(d) == {"screeningId", "diseases", "consistentWithStored", "meta"} and d["screeningId"] == sid
    assert list(d["diseases"]) == ["hypertension", "diabetes", "cvd"]
    hyp = d["diseases"]["hypertension"]
    assert hyp == {"method": "rule", "riskLevel": "High", "probability": None, "contributions": [],
                   "rule": {"sysBP": 150.0, "diaBP": 92.0, "sysThreshold": 140, "diaThreshold": 90,
                            "sysExceeds": True, "diaExceeds": True}}
    for k in ("diabetes", "cvd"):
        m = d["diseases"][k]
        assert set(m) == MODEL_KEYS and m["scoreSpace"] == "log-odds"
        assert set(m["remainder"]) == {"count", "shap"}
        assert len(m["contributions"]) == (7 if k == "diabetes" else 12) and m["remainder"]["count"] == 0
        assert all(set(c) == CONTRIB_KEYS for c in m["contributions"])
        assert abs(m["baseValue"] + sum(c["shap"] for c in m["contributions"]) - m["rawScore"]) < 2e-5
    assert d["consistentWithStored"] is None
    assert set(d["meta"]) == META_KEYS and d["meta"]["explanationVersion"] == "1" and d["meta"]["modelVersion"] == "2.0.0"
    # heart_rate is not on the form -> estimated, and flagged on the CVD bar
    assert [e["field"] for e in d["meta"]["estimatedFields"]] == ["heart_rate"]
    flagged = {c["feature"] for c in d["diseases"]["cvd"]["contributions"] if c["estimated"]}
    assert flagged == {"heartRate"}
    assert not any(c["estimated"] for c in d["diseases"]["diabetes"]["contributions"])


def test_probability_matches_predict_cards(env):
    sid = make_screening(env, **VARIANTS[1])
    cards, d = predict(env, sid).json(), explain(env, sid).json()
    for k in ("hypertension", "diabetes", "cvd"):
        for f in ("riskLevel", "probability"):
            assert d["diseases"][k][f] == cards[k][f]
    for k in ("diabetes", "cvd"):
        assert d["diseases"][k]["probabilityLabel"] == cards[k]["probabilityLabel"]


def test_bmi_computed_is_estimated(env):
    d = explain(env, make_screening(env, bmi=None)).json()
    assert "bmi_computed" in [e["field"] for e in d["meta"]["estimatedFields"]]
    for k, f in (("diabetes", "bmi"), ("cvd", "BMI")):
        assert {c["feature"]: c["estimated"] for c in d["diseases"][k]["contributions"]}[f] is True


def test_limit(env):
    sid = make_screening(env)
    full = explain(env, sid, limit=30).json()["diseases"]
    default = explain(env, sid).json()["diseases"]
    three = explain(env, sid, limit=3).json()["diseases"]
    for k in ("diabetes", "cvd"):
        cs = full[k]["contributions"]
        assert default[k]["contributions"] == cs[:10] and default[k]["remainder"]["count"] == max(0, len(cs) - 10)
        assert three[k]["contributions"] == cs[:3] and three[k]["remainder"]["count"] == len(cs) - 3
        assert abs(three[k]["remainder"]["shap"] - sum(c["shap"] for c in cs[3:])) < 1e-9
        assert explain(env, sid, limit=1).json()["diseases"][k]["contributions"] == cs[:1]


@pytest.mark.parametrize("limit", [0, 31, -1, "abc", ""])
def test_invalid_limit_422(env, limit):
    assert explain(env, make_screening(env), limit=limit).status_code == 422


# ---- read-only ---------------------------------------------------------------------------------------

def test_read_only(env):
    no_preds = make_screening(env)
    with_preds = make_screening(env, **VARIANTS[1])
    predict(env, with_preds)
    before = rows(env)
    assert rows(env, no_preds) == []
    for sid in (no_preds, with_preds):
        assert explain(env, sid).status_code == 200
        assert explain(env, sid, limit=3).status_code == 200
    assert explain(env, make_screening(env, age=15)).status_code == 422
    assert rows(env, no_preds) == []  # still no stored predictions
    after = rows(env)
    assert after[:len(before)] == before and len(after) == len(before)  # same rows, same ids, same contents


# ---- consistentWithStored ---------------------------------------------------------------------------

def test_consistent_with_stored(env):
    sid = make_screening(env, **VARIANTS[1])
    assert explain(env, sid).json()["consistentWithStored"] is None
    predict(env, sid)
    assert explain(env, sid).json()["consistentWithStored"] is True

    def alter(**fields):
        db = env.Session()
        p = db.query(Prediction).filter_by(screening_id=sid, disease="diabetes").one()
        orig = {k: getattr(p, k) for k in fields}
        for k, v in fields.items():
            setattr(p, k, v)
        db.commit()
        db.close()
        return orig

    orig = alter(probability=rows(env, sid)[1][4] + 5.0 if rows(env, sid)[1][2] == "diabetes" else 0.0)
    assert explain(env, sid).json()["consistentWithStored"] is False
    alter(**orig)
    assert explain(env, sid).json()["consistentWithStored"] is True
    orig = alter(risk_level="Low")
    assert explain(env, sid).json()["consistentWithStored"] is False
    alter(**orig)
    # an edit to the screening after the prediction makes the stored rows stale
    db = env.Session()
    from app.models import Screening
    s = db.query(Screening).filter_by(screening_id=sid).one()
    s.blood_glucose = 90.0
    db.commit()
    db.close()
    assert explain(env, sid).json()["consistentWithStored"] is False


def test_consistent_with_stored_row_sets(env):
    sid = make_screening(env, **VARIANTS[1])
    predict(env, sid)
    full = rows(env, sid)
    assert len(full) == 3

    def set_rows(keep, extra=()):
        db = env.Session()
        db.query(Prediction).filter_by(screening_id=sid).delete()
        for i, r in enumerate(list(keep) + list(extra)):
            db.add(Prediction(prediction_id=f"PX-{sid}-{i}", screening_id=sid, disease=r[2], risk_level=r[3],
                              probability=r[4], contributing_factors=r[5], model_version=r[6], created_at=r[7]))
        db.commit()
        db.close()

    set_rows([])
    assert explain(env, sid).json()["consistentWithStored"] is None
    for n in (1, 2):  # partial sets, even though every stored row matches
        for start in range(3):
            set_rows([full[(start + i) % 3] for i in range(n)])
            assert explain(env, sid).json()["consistentWithStored"] is False, (n, start)
    set_rows(full)
    assert explain(env, sid).json()["consistentWithStored"] is True
    set_rows(full, extra=[full[1]])  # duplicated diabetes row
    assert explain(env, sid).json()["consistentWithStored"] is False
    set_rows([full[0], full[1], full[1]])  # three rows but not the three diseases
    assert explain(env, sid).json()["consistentWithStored"] is False


# ---- cards vs contributions --------------------------------------------------------------------------

def _subsequence(wanted, seq):
    it = iter(seq)
    return all(any(w == s for s in it) for w in wanted)


def test_card_factors_are_subsequence_of_positive_contributions(env):
    predictor = predict_module.get_predictor()
    seen_levels = set()
    for over in VARIANTS:
        sid = make_screening(env, **over)
        cards = predict(env, sid).json()
        d = explain(env, sid, limit=30).json()["diseases"]
        intake, _ = screening_to_intake({**SCREENING, **over})
        model_intake = predictor.explain_detail(intake)["intake"]
        for k in ("diabetes", "cvd"):
            level = cards[k]["riskLevel"]
            if level == "Low":
                continue
            seen_levels.add(level)
            positives = [c["feature"] for c in d[k]["contributions"] if c["shap"] > 0]
            # card wording for each feature key (the predictor's own factor mapping, not string matching on labels)
            wording = {f: _format_plain_language_factor(f, None, model_intake) for f in positives}
            # the card may drop a duplicate-wording factor, and fills with non-positive ones when < 3 remain
            n = min(3, len(set(wording.values())))
            wanted = cards[k]["factors"][:n]
            assert len(wanted) == n
            assert _subsequence(wanted, [wording[f] for f in positives]), (over, k, wanted, wording)
            # and the order of the underlying feature keys is descending |shap| (contributions are sorted)
            mags = [abs(c["shap"]) for c in d[k]["contributions"] if c["shap"] > 0]
            assert mags == sorted(mags, reverse=True)
    assert {"Medium", "High"} <= seen_levels  # both card levels were exercised


# ---- latency ---------------------------------------------------------------------------------------------

def test_latency(env, capsys):
    sid = make_screening(env, **VARIANTS[1])
    explain(env, sid)  # warm
    times = []
    for _ in range(50):
        t = time.perf_counter()
        assert explain(env, sid).status_code == 200
        times.append((time.perf_counter() - t) * 1000)
    med = statistics.median(times)
    with capsys.disabled():
        print(f"\nexplanation latency over 50 warm calls: median {med:.1f} ms, p95 {sorted(times)[47]:.1f} ms, max {max(times):.1f} ms")
    assert med < 1000  # target < 50 ms is reported, not enforced (machine-dependent)
