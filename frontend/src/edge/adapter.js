// Port of backend/app/services/screening_adapter.py + the ClinicalIntake validators.
// Reads the screening, never mutates it. Returns { intake, report } or throws EdgeScoreError.
import { EdgeScoreError } from "./errors.js";
import { fmtG, round1, toNumber } from "./pyfmt.js";

const get = (obj, name) => (obj == null ? null : obj[name] ?? null);

/** Trimmed lowercase string, or null when null/blank (Python _text). */
function text(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim().toLowerCase();
  return s || null;
}

// ClinicalIntake field order (pydantic reports errors in this order) -> screening field name
const INTAKE_ORDER = [
  ["age", "age"], ["sysBP", "systolic_bp"], ["diaBP", "diastolic_bp"], ["bmi", "bmi"],
  ["glucose", "blood_glucose"], ["heartRate", "heart_rate"], ["cigsPerDay", "cigarettes_per_day"],
];

export function screeningToIntake(screening, A) {
  const report = {
    estimatedFields: [], assumptions: [], warnings: [],
    reportedHistory: { diabetes: false, hypertension: false, cvd: false, onBpMedication: false },
  };
  const missing = [];
  const invalid = new Set(); // insertion-ordered, like the Python dict
  const num = (name) => {
    try {
      return toNumber(get(screening, name));
    } catch {
      invalid.add(name);
      return null;
    }
  };

  const age = num("age");
  if (age === null && !invalid.has("age")) missing.push("age");
  else if (age !== null && age < A.minAdultAge) {
    throw new EdgeScoreError("not_eligible_age", [],
      `Predictions are only available for adults (age >= ${A.minAdultAge}), got ${fmtG(age)}`);
  }

  const g = text(get(screening, "gender"));
  let gender = null;
  if (g === null) missing.push("gender");
  else gender = A.genderMap[g] ?? A.genderOther;

  const s = text(get(screening, "smoking_history"));
  let smoking;
  if (A.smokingValues.includes(s)) smoking = s;
  else if (s === null || A.smokingNoInfo.includes(s)) {
    smoking = "No Info";
    if (s === null) report.assumptions.push("smoking_history missing: treated as 'No Info'");
  } else {
    smoking = null;
    invalid.add("smoking_history");
  }

  const sys = num("systolic_bp"), dia = num("diastolic_bp"), glucose = num("blood_glucose");
  for (const [name, v] of [["systolic_bp", sys], ["diastolic_bp", dia], ["blood_glucose", glucose]]) {
    if (v === null && !invalid.has(name)) missing.push(name);
  }

  let bmi = num("bmi");
  if (bmi === null) {
    const height = num("height"), weight = num("weight");
    if (height && weight && height > 0 && weight > 0) {
      const m = height / 100.0;
      bmi = round1(weight / (m * m));
      report.estimatedFields.push({ field: "bmi_computed", value: bmi,
        reason: "computed from height (cm) and weight (kg): kg / m^2" });
    } else if (!invalid.has("bmi")) missing.push("bmi");
  }

  const yesNo = (name, assume = true) => {
    const v = get(screening, name);
    const t = text(v === true ? "yes" : v === false ? "no" : v);
    if (t === null) {
      if (assume) report.assumptions.push(`${name} missing: assumed 'no' (0)`);
      return 0;
    }
    if (!Object.hasOwn(A.yesNo, t)) { invalid.add(name); return null; }
    return A.yesNo[t];
  };
  const bpMeds = yesNo("on_bp_medication");
  const heartDisease = yesNo("prev_cvd");
  const prevDiabetes = yesNo("prev_diabetes", false);
  const prevHypertension = yesNo("prev_hypertension", false);

  let hr = num("heart_rate");
  if (hr === null) {
    hr = A.defaultHeartRate;
    report.estimatedFields.push({ field: "heart_rate", value: hr,
      reason: "not recorded: median heart rate (bpm) of the CVD training data" });
  }
  const cigsIn = num("cigarettes_per_day");
  const current = smoking === "current";
  let cigs;
  if (current) {
    cigs = cigsIn;
    if (cigs === null) {
      cigs = A.defaultCigsPerDayCurrentSmoker;
      report.estimatedFields.push({ field: "cigarettes_per_day", value: cigs,
        reason: "current smoker, not recorded: median cigarettes/day among current smokers in the CVD training data" });
    }
  } else {
    cigs = 0;
    if (cigsIn !== null && cigsIn !== 0) report.warnings.push("cigarettes_per_day_ignored: patient is not a current smoker");
  }

  if (missing.length) throw new EdgeScoreError("missing_fields", missing);
  if (invalid.size) throw new EdgeScoreError("invalid_values", [...invalid]);

  // ClinicalIntake range validators (inclusive); NaN fails like in pydantic
  const values = { age, sysBP: sys, diaBP: dia, heartRate: hr, bmi, glucose, cigsPerDay: cigs };
  const bad = [];
  for (const [key, screeningName] of INTAKE_ORDER) {
    const [lo, hi] = A.bounds[key];
    const v = values[key];
    if (!(lo <= v && v <= hi) && !bad.includes(screeningName)) bad.push(screeningName);
  }
  if (bad.length) throw new EdgeScoreError("invalid_values", bad);

  const intake = {
    gender, age, sysBP: sys, diaBP: dia, heart_disease: heartDisease, smoking_history: smoking,
    bmi, blood_glucose_level: glucose, heartRate: hr, BPMeds: bpMeds,
    sex: gender === "Male" ? 1 : 0, currentSmoker: current ? 1 : 0, cigsPerDay: cigs,
    BMI: bmi, glucose,
  };

  for (const [model, lo, hi] of A.trainAgeRange) {
    if (!(lo <= age && age <= hi)) {
      report.warnings.push(`age_outside_training_range: ${model} model was trained on ages ${lo}-${hi}, got ${fmtG(age)}`);
    }
  }
  report.reportedHistory = { diabetes: prevDiabetes === 1, hypertension: prevHypertension === 1,
    cvd: heartDisease === 1, onBpMedication: bpMeds === 1 };
  for (const [flag, code] of [["diabetes", "reported_prior_diabetes"], ["hypertension", "reported_prior_hypertension"],
    ["cvd", "reported_prior_cvd"], ["onBpMedication", "on_bp_medication"]]) {
    if (report.reportedHistory[flag]) report.warnings.push(code);
  }
  return { intake, report };
}
