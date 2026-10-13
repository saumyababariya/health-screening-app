# Error analysis of the frozen final models

Requested by the mentor. Nothing was changed because of these findings: they are limitations of the current models. The main analysis uses out-of-fold predictions on training data only. The test set appears only in a short, descriptive confirmation (it had already been used once for the final evaluation). Subgroup results are exploratory and not corrected for multiple comparisons.

## Diabetes

- **Who is missed.** At the screening cut-off the model misses 1267 of 6730 true cases (18.8%) and raises 9099 false alarms (15.3% of healthy people). At the High cut-off it misses 34.1% of cases. Of the cases missed at the screening cut-off, 60.9% are near misses (probability at least half the cut-off) and 18.2% are confident misses (below a quarter of it).
- **What missed cases look like** (compared with caught cases, standardized difference; negative = lower in missed cases): blood_glucose_level -1.18 (mean 150.65 vs 203.82); age -0.85 (mean 51.84 vs 63.59); bmi -0.75 (mean 28.10 vs 33.04); hypertension -0.73 (mean 0.04 vs 0.30); heart_disease -0.57 (mean 0.02 vs 0.18).
- **Subgroups** (exploratory, not corrected for multiple comparisons; overall OOF recall 81.2%): 16 subgroups have recall clearly different from overall and 0 are miscalibrated (see table below). Too small to judge: gender: gender_Other.
- **Robustness to measurement error.** With typical noise 6.8% of people change risk band (recall at t_screen changes by -6.6 points, ROC-AUC -0.060); with poor-quality measurements 12.9% change band (recall -11.5 points, ROC-AUC -0.116). Movement into or out of High: 3.2% (typical), 7.2% (poor).
- **Borderline cases.** 6.1% of people are within 0.02 of the screening cut-off (13.1% within 0.05) and 3.3% within 0.02 of the High cut-off (7.2% within 0.05).
- **Test confirmation (descriptive).** Miss rate at t_screen: 18.8% out-of-fold vs 16.5% on test; false-alarm rate 15.3% vs 15.1%. Top missed-case features: out-of-fold blood_glucose_level, age, bmi, hypertension, heart_disease; test blood_glucose_level, age, hypertension, bmi, heart_disease. Flagged subgroups: 16 out-of-fold, 14 on test, 14 in both (lists in the JSON).

Flagged or too-small subgroups (out-of-fold):

| Subgroup | n | Positives | Recall at t_screen (95% CI) | Calibration gap (95% CI) | Flags |
|---|---|---|---|---|---|
| age_band: 18-39 | 22620 | 500 | 43.0% (38.6% to 47.5%) | -0.000 (-0.002 to +0.001) | recall differs from overall (CI excludes overall recall) |
| age_band: 40-59 | 23497 | 2296 | 73.3% (71.5% to 75.1%) | +0.001 (-0.002 to +0.003) | recall differs from overall (CI excludes overall recall) |
| age_band: 60+ | 20090 | 3934 | 90.6% (89.7% to 91.5%) | -0.000 (-0.004 to +0.003) | recall differs from overall (CI excludes overall recall) |
| gender: gender_Female | 40049 | 3521 | 78.8% (77.5% to 80.1%) | +0.000 (-0.002 to +0.002) | recall differs from overall (CI excludes overall recall) |
| gender: gender_Male | 26145 | 3209 | 83.8% (82.4% to 85.1%) | -0.000 (-0.003 to +0.003) | recall differs from overall (CI excludes overall recall) |
| gender: gender_Other | 13 | 0 | n/a | +0.027 (+0.006 to +0.052) | too small |
| bmi_band: <18.5 | 800 | 30 | 43.3% (25.8% to 61.3%) | -0.003 (-0.013 to +0.007) | recall differs from overall (CI excludes overall recall) |
| bmi_band: 18.5-25 | 13864 | 648 | 62.2% (58.4% to 65.8%) | -0.001 (-0.004 to +0.002) | recall differs from overall (CI excludes overall recall) |
| bmi_band: 25-30 | 33326 | 2664 | 73.3% (71.5% to 75.0%) | +0.001 (-0.001 to +0.003) | recall differs from overall (CI excludes overall recall) |
| bmi_band: 30+ | 18217 | 3388 | 91.4% (90.5% to 92.4%) | -0.000 (-0.004 to +0.004) | recall differs from overall (CI excludes overall recall) |
| smoking_history: smoking_history_No Info | 18132 | 1139 | 65.1% (62.3% to 67.7%) | +0.000 (-0.002 to +0.003) | recall differs from overall (CI excludes overall recall) |
| smoking_history: smoking_history_former | 7516 | 1289 | 91.5% (89.9% to 92.9%) | -0.000 (-0.007 to +0.006) | recall differs from overall (CI excludes overall recall) |
| smoking_history: smoking_history_never | 25276 | 2636 | 83.8% (82.5% to 85.2%) | -0.000 (-0.003 to +0.003) | recall differs from overall (CI excludes overall recall) |
| hypertension: hypertension=0 | 60231 | 5039 | 75.9% (74.8% to 77.2%) | +0.000 (-0.001 to +0.002) | recall differs from overall (CI excludes overall recall) |
| hypertension: hypertension=1 | 5976 | 1691 | 96.8% (95.9% to 97.5%) | -0.003 (-0.013 to +0.006) | recall differs from overall (CI excludes overall recall) |
| heart_disease: heart_disease=0 | 63062 | 5732 | 78.2% (77.2% to 79.3%) | +0.000 (-0.001 to +0.002) | recall differs from overall (CI excludes overall recall) |
| heart_disease: heart_disease=1 | 3145 | 998 | 98.0% (97.0% to 98.8%) | -0.005 (-0.017 to +0.007) | recall differs from overall (CI excludes overall recall) |

## CVD (10-year heart disease)

- **Who is missed.** At the screening cut-off the model misses 146 of 515 true cases (28.3%) and raises 1060 false alarms (36.8% of healthy people). At the High cut-off it misses 69.7% of cases. Of the cases missed at the screening cut-off, 69.2% are near misses (probability at least half the cut-off) and 2.1% are confident misses (below a quarter of it).
- **What missed cases look like** (compared with caught cases, standardized difference; negative = lower in missed cases): age -1.79 (mean 46.77 vs 57.55); sysBP -1.37 (mean 123.36 vs 152.54); prevalentHyp -1.27 (mean 0.13 vs 0.66); diaBP -0.82 (mean 80.19 vs 90.15); glucose -0.46 (mean 77.34 vs 92.92).
- **Subgroups** (exploratory, not corrected for multiple comparisons; overall OOF recall 71.7%): 11 subgroups have recall clearly different from overall and 0 are miscalibrated (see table below). Too small to judge: bmi_band: <18.5.
- **Robustness to measurement error.** With typical noise 3.8% of people change risk band (recall at t_screen changes by +0.1 points, ROC-AUC -0.001); with poor-quality measurements 9.6% change band (recall -0.4 points, ROC-AUC -0.006). Movement into or out of High: 1.5% (typical), 3.7% (poor).
- **Hypertension rule flag.** The dataset's prevalentHyp label and the rule (sysBP >= 140 or diaBP >= 90) agree on 89.6% of training rows (dataset prevalence 31.0%, rule 35.6%). Using the rule as the live app does moves 1.6% of people to another band and changes mean risk by +0.0007; recall at t_screen goes 71.7% to 71.7%, precision 25.8% to 25.7%. Measurement noise flips the rule flag for 5.3% (typical) to 14.3% (poor) of people, and 33.1% of people sit within 5 mmHg of a cut-off.
- **A wrong diabetes flag feeding the CVD model.** Switching diabetes 0 to 1 raises CVD probability by +0.0450 on average (max +0.1915) and moves 24.4% of those people to another band; switching 1 to 0 changes it by -0.0767 on average (largest drop -0.1913), moving 25.0% of 88 such people.
- **Borderline cases.** 13.2% of people are within 0.02 of the screening cut-off (34.8% within 0.05) and 4.9% within 0.02 of the High cut-off (12.2% within 0.05).
- **Test confirmation (descriptive).** Miss rate at t_screen: 28.3% out-of-fold vs 34.9% on test; false-alarm rate 36.8% vs 34.8%. Top missed-case features: out-of-fold age, sysBP, prevalentHyp, diaBP, glucose; test age, sysBP, prevalentHyp, diaBP, sex. Flagged subgroups: 11 out-of-fold, 4 on test, 4 in both (lists in the JSON).

Flagged or too-small subgroups (out-of-fold):

| Subgroup | n | Positives | Recall at t_screen (95% CI) | Calibration gap (95% CI) | Flags |
|---|---|---|---|---|---|
| age_band: <45 | 1128 | 65 | 18.5% (9.7% to 28.6%) | +0.011 (-0.002 to +0.025) | recall differs from overall (CI excludes overall recall) |
| age_band: 45-54 | 1205 | 182 | 56.6% (49.7% to 63.0%) | -0.016 (-0.036 to +0.004) | recall differs from overall (CI excludes overall recall) |
| age_band: 55+ | 1059 | 268 | 94.8% (91.9% to 97.2%) | +0.008 (-0.017 to +0.033) | recall differs from overall (CI excludes overall recall) |
| sex: sex=0 | 1938 | 249 | 63.9% (58.1% to 69.5%) | +0.003 (-0.012 to +0.017) | recall differs from overall (CI excludes overall recall) |
| sex: sex=1 | 1454 | 266 | 78.9% (74.1% to 83.6%) | -0.002 (-0.020 to +0.017) | recall differs from overall (CI excludes overall recall) |
| prevalentHyp: prevalentHyp=0 | 2339 | 254 | 50.0% (44.0% to 55.8%) | +0.003 (-0.010 to +0.016) | recall differs from overall (CI excludes overall recall) |
| prevalentHyp: prevalentHyp=1 | 1053 | 261 | 92.7% (89.3% to 95.7%) | -0.003 (-0.029 to +0.022) | recall differs from overall (CI excludes overall recall) |
| BPMeds: BPMeds=1 | 96 | 35 | 94.3% (85.3% to 100.0%) | +0.012 (-0.089 to +0.098) | recall differs from overall (CI excludes overall recall) |
| bmi_band: <18.5 | 46 | 6 | 66.7% (25.0% to 100.0%) | -0.017 (-0.107 to +0.070) | too small |
| bmi_band: 18.5-25 | 1501 | 181 | 63.0% (55.2% to 69.7%) | +0.006 (-0.010 to +0.021) | recall differs from overall (CI excludes overall recall) |
| bmi_band: 30+ | 438 | 84 | 82.1% (74.3% to 90.6%) | +0.009 (-0.026 to +0.044) | recall differs from overall (CI excludes overall recall) |
| diabetes: diabetes=1 | 88 | 32 | 90.6% (80.0% to 100.0%) | +0.008 (-0.089 to +0.099) | recall differs from overall (CI excludes overall recall) |

## Limitations we cannot compute here

- The diabetes and CVD models were trained on **different populations** (a diabetes dataset and the Framingham-style CVD dataset), so the chained prediction (diabetes result feeding the CVD model) mixes populations.
- There is **no Indian field data**; performance in ASHA screening populations is unknown.
- **Hypothesis, not a finding:** the diabetes label may have been defined using HbA1c, which an ASHA worker cannot measure in the field. We have not confirmed this from the data; if true, the model would rely on a different signal than field measurements provide.
- Measurement noise here is simulated with assumed standard deviations; real field error may differ.
- Subgroup results are small-sample and exploratory; groups marked too small cannot be judged.

## Suggested wording for the report

> We examined where the frozen models fail using out-of-fold predictions on the training data. Recall at the screening cut-off depends strongly on age: for diabetes it is 43.0% at ages 18-39 versus 90.6% at 60+, and for CVD 18.5% under 45 versus 94.8% at 55+ (exploratory, uncorrected for multiple comparisons). Calibration is good in almost every subgroup. Under simulated poor-quality measurements 12.9% (diabetes) and 9.6% (CVD) of people change risk band, and diabetes recall at the screening cut-off falls by 11.5 points. The CVD model also shifts when the hypertension and diabetes inputs are derived differently from how the training data defined them. These are limitations of the current models, not improvements, and the models have not been validated on Indian field data.

Figures: saved to ml\scripts\results\figures
