"""
Demo scenarios for the live predictor (Task 6)
==============================================
Runs 8 hand-made, made-up profiles (no identity fields, no patient data) through the backend
HealthScreeningPredictor and the /predict factor logic, prints a table and writes
ml/scripts/results/demo_scenarios.json.

Run from the repo root with the backend interpreter (it has the backend packages):
    E:\\semextra\\ASHA\\venv-backend\\Scripts\\python.exe ml/scripts/demo_scenarios.py
"""
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "backend"))
sys.dont_write_bytecode = True

from app.ml.predictor import HealthScreeningPredictor  # noqa: E402
from app.routers.predict import extract_top_shap_factors  # noqa: E402
from app.schemas.features import ClinicalIntake  # noqa: E402

OUT = os.path.join(ROOT, "ml", "scripts", "results", "demo_scenarios.json")

SCENARIOS = [
    ("1 young healthy", dict(gender="Female", age=24, sysBP=110.0, diaBP=70.0, heart_disease=0,
                             smoking_history="never", bmi=21.0, blood_glucose_level=85.0, heartRate=68.0, BPMeds=0)),
    ("2 middle-aged normal", dict(gender="Male", age=45, sysBP=124.0, diaBP=80.0, heart_disease=0,
                                  smoking_history="never", bmi=25.0, blood_glucose_level=100.0, heartRate=72.0, BPMeds=0)),
    ("3 hypertensive woman", dict(gender="Female", age=52, sysBP=156.0, diaBP=98.0, heart_disease=0,
                                  smoking_history="never", bmi=29.0, blood_glucose_level=105.0, heartRate=78.0, BPMeds=1)),
    ("4 borderline glucose male", dict(gender="Male", age=50, sysBP=130.0, diaBP=84.0, heart_disease=0,
                                       smoking_history="former", bmi=28.5, blood_glucose_level=140.0, heartRate=76.0, BPMeds=0)),
    ("5 high-glucose older male", dict(gender="Male", age=68, sysBP=138.0, diaBP=86.0, heart_disease=0,
                                       smoking_history="former", bmi=30.0, blood_glucose_level=220.0, heartRate=80.0, BPMeds=0)),
    ("6 heavy smoker, high BP", dict(gender="Male", age=58, sysBP=168.0, diaBP=102.0, heart_disease=0,
                                     smoking_history="current", bmi=27.0, blood_glucose_level=118.0, heartRate=88.0,
                                     BPMeds=0, currentSmoker=1, cigsPerDay=30.0)),
    ("7 young woman, high BMI", dict(gender="Female", age=28, sysBP=118.0, diaBP=76.0, heart_disease=0,
                                     smoking_history="never", bmi=38.0, blood_glucose_level=100.0, heartRate=74.0, BPMeds=0)),
    ("8 older woman, diabetic glucose", dict(gender="Female", age=70, sysBP=146.0, diaBP=88.0, heart_disease=0,
                                             smoking_history="never", bmi=31.0, blood_glucose_level=250.0, heartRate=82.0, BPMeds=1)),
]


def run():
    predictor = HealthScreeningPredictor()
    predictor.load_artifacts()
    rows = []
    for name, profile in SCENARIOS:
        raw = ClinicalIntake(**profile).to_raw_dict()
        res = predictor.predict(raw, generate_shap=True)
        d = res["derived_inputs"]
        intake = {**raw, "hypertension": d["hypertension"], "prevalentHyp": d["prevalentHyp"],
                  "diabetes": d["diabetes_flag_for_cvd"]}
        row = {"scenario": name, "inputs": profile,
               "hypertension": "High" if res["hypertension_rule_result"] else "Low",
               "derived_diabetes_flag_for_cvd": d["diabetes_flag_for_cvd"]}
        for key in ("diabetes", "cvd"):
            r = res[key]
            row[key] = {"band": r["risk_band"], "probability_pct": round(r["model_probability"] * 100, 1),
                        "top_factors": extract_top_shap_factors(r["shap_explanations"], intake, 3, r["risk_band"])}
        rows.append(row)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"note": "Made-up profiles; not patient data. Screening support only.", "scenarios": rows}, f, indent=2)
    return rows


def show(rows):
    print(f"{'scenario':<32} {'inputs':<62} {'HTN':<5} {'DM band':<7} {'DM %':>5} {'CVD band':<8} {'CVD %':>5} DMflag")
    for r in rows:
        i = r["inputs"]
        inp = (f"{i['gender'][0]} {i['age']:.0f}y BP {i['sysBP']:.0f}/{i['diaBP']:.0f} BMI {i['bmi']} "
               f"glu {i['blood_glucose_level']:.0f} smk {i['smoking_history']}")
        print(f"{r['scenario']:<32} {inp:<62} {r['hypertension']:<5} {r['diabetes']['band']:<7} "
              f"{r['diabetes']['probability_pct']:>5} {r['cvd']['band']:<8} {r['cvd']['probability_pct']:>5} "
              f"{r['derived_diabetes_flag_for_cvd']}")
    print()
    for r in rows:
        print(r["scenario"])
        print("   diabetes top factors:", "; ".join(r["diabetes"]["top_factors"]))
        print("   cvd top factors:     ", "; ".join(r["cvd"]["top_factors"]))


if __name__ == "__main__":
    show(run())
