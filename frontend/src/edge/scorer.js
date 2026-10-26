// Three-stage chain + result cards, mirroring HealthScreeningPredictor.predict() and build_result_cards().
import { screeningToIntake } from "./adapter.js";
import { band, cvdCalibrate, cvdRaw, diabetesCalibrate, diabetesRaw, hypertensionRule, prepareDiabetes } from "./models.js";
import { pyFloat, round1 } from "./pyfmt.js";

const CARD_NAMES = { diabetes: "Diabetes Risk", cvd: "Cardiovascular (CVD) Risk" };

function probabilityLabel(p) {
  if (p < 1) return "<1%";
  if (p > 99) return ">99%";
  return `${Math.floor(p + 0.5)}%`;
}

function hypertensionFactors(flag, sys, dia) {
  const f = [];
  if (flag === 1) {
    if (sys && sys >= 140) f.push(`Elevated Systolic BP (${pyFloat(sys)} mmHg ≥ 140)`);
    if (dia && dia >= 90) f.push(`Elevated Diastolic BP (${pyFloat(dia)} mmHg ≥ 90)`);
  } else {
    f.push(`Systolic BP (${pyFloat(sys)} mmHg)`);
    f.push(`Diastolic BP (${pyFloat(dia)} mmHg)`);
  }
  return f.slice(0, 3);
}

export function createScorer(assets) {
  const D = assets.diabetes;
  const C = assets.cvd;
  const P = prepareDiabetes(D);

  /** Unrounded calibrated probabilities and bands. Throws EdgeScoreError. */
  function scoreRaw(screening) {
    const { intake, report } = screeningToIntake(screening, assets.adapter);
    const hyp = hypertensionRule(intake.sysBP, intake.diaBP, assets.hypertension);
    const diabProb = diabetesCalibrate(D, diabetesRaw(P, { ...intake, hypertension: hyp }));
    const flag = diabProb >= C.diabetesFlagThreshold ? 1 : 0;
    const cvdProb = cvdCalibrate(C, cvdRaw(C, { ...intake, prevalentHyp: hyp, diabetes: flag }));
    return {
      intake, report, hypertension: hyp,
      diabetes: { probability: diabProb, band: band(diabProb, D.thresholds) },
      cvd: { probability: cvdProb, band: band(cvdProb, C.thresholds) },
    };
  }

  function score(screening) {
    const r = scoreRaw(screening);
    const hypLevel = r.hypertension === 1 ? "High" : "Low";
    const out = {
      hypertension: {
        diseaseName: "Hypertension Risk", riskLevel: hypLevel, probability: null, probabilityLabel: null,
        method: "rule", factors: hypertensionFactors(r.hypertension, r.intake.sysBP, r.intake.diaBP),
        recommendation: assets.recommendations.hypertension[hypLevel],
      },
    };
    for (const key of ["diabetes", "cvd"]) {
      const pct = round1(r[key].probability * 100.0);
      out[key] = {
        diseaseName: CARD_NAMES[key], riskLevel: r[key].band, probability: pct,
        probabilityLabel: probabilityLabel(pct), method: "model", factors: [],
        recommendation: assets.recommendations[key][r[key].band],
      };
    }
    out.meta = {
      source: "edge", estimatedFields: r.report.estimatedFields, assumptions: r.report.assumptions,
      warnings: r.report.warnings, reportedHistory: r.report.reportedHistory,
      explanationPending: true, modelVersion: assets.modelVersion,
    };
    return out;
  }

  return { score, scoreRaw };
}
