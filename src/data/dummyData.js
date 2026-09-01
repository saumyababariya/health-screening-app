// Hardcoded Fake Data for Supervisor Dashboard

export const summaryStats = {
  totalScreened: 124,
  highRisk: 18,
  mediumRisk: 42,
  lowRisk: 64,
  lastUpdated: "Sep 02, 2026",
  sector: "Sector 4 - Rural Health Post"
};

export const patientRecords = [
  {
    patientId: "P-1029",
    age: 58,
    gender: "Male",
    screeningDate: "2026-08-28",
    diabetes: {
      riskLevel: "Medium",
      probability: 62,
      factors: ["High BMI", "Family History"]
    },
    hypertension: {
      riskLevel: "High",
      probability: 85,
      factors: ["High Systolic BP (165 mmHg)", "High Diastolic BP (105 mmHg)"]
    },
    cvd: {
      riskLevel: "High",
      probability: 78,
      factors: ["Severe BP", "Regular Smoking"]
    },
    overallStatus: "High"
  },
  {
    patientId: "P-1044",
    age: 62,
    gender: "Female",
    screeningDate: "2026-08-29",
    diabetes: {
      riskLevel: "High",
      probability: 91,
      factors: ["Blood Glucose 240 mg/dL", "Previous Diagnosis"]
    },
    hypertension: {
      riskLevel: "Medium",
      probability: 58,
      factors: ["Elevated BP (138/88 mmHg)"]
    },
    cvd: {
      riskLevel: "Medium",
      probability: 52,
      factors: ["Age > 60", "Low Physical Activity"]
    },
    overallStatus: "High"
  },
  {
    patientId: "P-1081",
    age: 51,
    gender: "Male",
    screeningDate: "2026-08-30",
    diabetes: {
      riskLevel: "High",
      probability: 76,
      factors: ["High Glucose", "Obesity"]
    },
    hypertension: {
      riskLevel: "High",
      probability: 88,
      factors: ["BP 155/95 mmHg", "Chest Discomfort"]
    },
    cvd: {
      riskLevel: "High",
      probability: 82,
      factors: ["Shortness of Breath", "High BP"]
    },
    overallStatus: "High"
  },
  {
    patientId: "P-1067",
    age: 49,
    gender: "Female",
    screeningDate: "2026-08-31",
    diabetes: {
      riskLevel: "Medium",
      probability: 48,
      factors: ["Family History of Diabetes"]
    },
    hypertension: {
      riskLevel: "High",
      probability: 74,
      factors: ["BP 148/92 mmHg"]
    },
    cvd: {
      riskLevel: "Medium",
      probability: 45,
      factors: ["Elevated BP"]
    },
    overallStatus: "Medium"
  },
  {
    patientId: "P-1092",
    age: 44,
    gender: "Male",
    screeningDate: "2026-09-01",
    diabetes: {
      riskLevel: "Medium",
      probability: 55,
      factors: ["Waist Circumference 96cm"]
    },
    hypertension: {
      riskLevel: "Medium",
      probability: 50,
      factors: ["Occasional Alcohol"]
    },
    cvd: {
      riskLevel: "Low",
      probability: 22,
      factors: ["None"]
    },
    overallStatus: "Medium"
  },
  {
    patientId: "P-1052",
    age: 42,
    gender: "Female",
    screeningDate: "2026-09-01",
    diabetes: {
      riskLevel: "Low",
      probability: 18,
      factors: ["None"]
    },
    hypertension: {
      riskLevel: "Low",
      probability: 24,
      factors: ["None"]
    },
    cvd: {
      riskLevel: "Low",
      probability: 15,
      factors: ["None"]
    },
    overallStatus: "Low"
  },
  {
    patientId: "P-1105",
    age: 38,
    gender: "Male",
    screeningDate: "2026-09-02",
    diabetes: {
      riskLevel: "Low",
      probability: 12,
      factors: ["None"]
    },
    hypertension: {
      riskLevel: "Low",
      probability: 19,
      factors: ["None"]
    },
    cvd: {
      riskLevel: "Low",
      probability: 14,
      factors: ["None"]
    },
    overallStatus: "Low"
  }
];

export const diseaseBreakdown = {
  diabetes: { high: 14, medium: 32, low: 78 },
  hypertension: { high: 22, medium: 48, low: 54 },
  cvd: { high: 12, medium: 28, low: 84 }
};
