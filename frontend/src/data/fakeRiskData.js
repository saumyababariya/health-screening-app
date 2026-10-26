/**
 * Fake Risk Results JSON structure for Non-Communicable Disease (NCD) screening display.
 * Used during Week 4 frontend milestone prior to ML model / backend integration.
 */
export const defaultFakeRiskResults = {
  diabetes: {
    diseaseName: "Diabetes Risk",
    riskLevel: "Medium", // Low | Medium | High
    probability: 62,
    factors: [
      "High BMI (27.4)",
      "Family History of Diabetes",
      "Elevated Blood Glucose"
    ],
    recommendation: "Advise dietary modifications, reduce refined sugar intake, and schedule follow-up fasting glucose test in 30 days."
  },
  hypertension: {
    diseaseName: "Hypertension Risk",
    riskLevel: "High", // Low | Medium | High
    probability: 85,
    factors: [
      "High Systolic BP (165 mmHg)",
      "High Diastolic BP (105 mmHg)",
      "Dizziness Symptoms"
    ],
    recommendation: "Urgent referral to Community Health Center doctor for anti-hypertensive clinical evaluation and salt reduction counseling."
  },
  cvd: {
    diseaseName: "Cardiovascular (CVD) Risk",
    riskLevel: "High", // Low | Medium | High
    probability: 78,
    factors: [
      "High Blood Pressure",
      "Smoking History",
      "Age > 55"
    ],
    recommendation: "Immediate referral for cardiovascular triage, cessation counseling for tobacco, and ECG monitoring at primary health center."
  }
};

/**
 * Helper to generate contextual fake risk JSON based on patient intake data.
 * @param {Object} patientData Submitted patient screening form data
 * @returns {Object} Fake risk results for Diabetes, Hypertension, and CVD
 */
export const getFakeRiskResults = (patientData) => {
  if (!patientData) return defaultFakeRiskResults;

  const bmiVal = patientData.bmi ? Number(patientData.bmi) : null;
  const sysBp = Number(patientData.systolic_bp ?? patientData.sys_bp) || null;
  const diaBp = Number(patientData.diastolic_bp ?? patientData.dia_bp) || null;
  const glucose = Number(patientData.blood_glucose ?? patientData.glucose) || null;
  const smoking = patientData.smoking_history || patientData.tobacco;
  const famDiabetes = patientData.family_history_diabetes ?? patientData.fam_diabetes;

  const hasDizziness = Array.isArray(patientData.symptoms)
    ? patientData.symptoms.includes('dizziness_headache') || patientData.symptoms.includes('Dizziness / Headaches')
    : typeof patientData.symptoms === 'string'
      ? patientData.symptoms.includes('dizziness')
      : false;

  return {
    diabetes: {
      diseaseName: "Diabetes Risk",
      riskLevel: (glucose && glucose > 140) || (bmiVal && bmiVal > 28) ? "High" : "Medium",
      probability: (glucose && glucose > 140) ? 76 : 62,
      factors: [
        bmiVal ? `Calculated BMI (${bmiVal})` : "High BMI",
        famDiabetes === 'yes' ? "Family History of Diabetes" : "Glucose Check Required",
        glucose ? `Blood Glucose (${glucose} mg/dL)` : "Elevated Blood Glucose"
      ],
      recommendation: "Advise dietary modifications, reduce refined sugar intake, and schedule follow-up fasting glucose test in 30 days."
    },
    hypertension: {
      diseaseName: "Hypertension Risk",
      riskLevel: (sysBp && sysBp >= 140) ? "High" : "Medium",
      probability: (sysBp && sysBp >= 140) ? 85 : 45,
      factors: [
        sysBp ? `High Systolic BP (${sysBp} mmHg)` : "High Systolic BP",
        diaBp ? `High Diastolic BP (${diaBp} mmHg)` : "High Diastolic BP",
        hasDizziness ? "Dizziness Symptoms" : "BP Screening Required"
      ],
      recommendation: "Urgent referral to Community Health Center doctor for anti-hypertensive clinical evaluation and salt reduction counseling."
    },
    cvd: {
      diseaseName: "Cardiovascular (CVD) Risk",
      riskLevel: (sysBp && sysBp >= 140) || (smoking && smoking !== 'never' && smoking !== 'no_info') ? "High" : "Low",
      probability: (sysBp && sysBp >= 140) ? 78 : 32,
      factors: [
        sysBp ? `High Blood Pressure (${sysBp} mmHg)` : "High Blood Pressure",
        smoking ? `Smoking History (${smoking})` : "Smoking History",
        patientData.age ? `Age (${patientData.age} Yrs)` : "Age Factors"
      ],
      recommendation: "Immediate referral for cardiovascular triage, cessation counseling for tobacco, and ECG monitoring at primary health center."
    }
  };
};
