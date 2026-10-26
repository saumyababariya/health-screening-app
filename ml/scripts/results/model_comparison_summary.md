# Model comparison summary (leak-free CV)

Repeated stratified 5-fold CV on the clean train split only; scaling and SMOTE are fitted inside each fold.
Threshold 0.5 for precision/recall/F1. Test sets were not used. This file makes no model recommendation.

## diabetes

Train rows: 66207, prevalence 0.1017, folds: 5 x 3 repeats, scikit-learn 1.6.1, imbalanced-learn 0.14.2, xgboost 3.4.1.

| Candidate | PR-AUC | ROC-AUC | Precision | Recall | F1 |
|---|---|---|---|---|---|
| xgboost__weights | 0.710 +/- 0.007 | 0.924 +/- 0.003 | 0.345 +/- 0.005 | 0.844 +/- 0.011 | 0.489 +/- 0.006 |
| xgboost__smote | 0.697 +/- 0.009 | 0.919 +/- 0.003 | 0.544 +/- 0.014 | 0.625 +/- 0.016 | 0.582 +/- 0.008 |
| random_forest__weights | 0.687 +/- 0.009 | 0.910 +/- 0.003 | 0.475 +/- 0.009 | 0.672 +/- 0.011 | 0.556 +/- 0.007 |
| random_forest__smote | 0.671 +/- 0.008 | 0.902 +/- 0.004 | 0.461 +/- 0.007 | 0.659 +/- 0.009 | 0.542 +/- 0.006 |
| logreg__weights | 0.633 +/- 0.010 | 0.891 +/- 0.005 | 0.321 +/- 0.005 | 0.785 +/- 0.010 | 0.456 +/- 0.005 |
| logreg__smote | 0.633 +/- 0.010 | 0.891 +/- 0.005 | 0.322 +/- 0.005 | 0.785 +/- 0.010 | 0.456 +/- 0.005 |

Top 2 by PR-AUC: **xgboost__weights**, **xgboost__smote**.
The top two are separated by more than one std on PR-AUC.

Leaky reference (flawed method, not a candidate):

| Candidate | PR-AUC | ROC-AUC | Precision | Recall | F1 |
|---|---|---|---|---|---|
| LEAKY_REFERENCE_rf_smote_before_cv | 0.987 +/- 0.000 | 0.985 +/- 0.001 | 0.957 +/- 0.002 | 0.913 +/- 0.002 | 0.935 +/- 0.002 |

## cvd

Train rows: 3392, prevalence 0.1518, folds: 5 x 3 repeats, scikit-learn 1.6.1, imbalanced-learn 0.14.2, xgboost 3.4.1.

| Candidate | PR-AUC | ROC-AUC | Precision | Recall | F1 |
|---|---|---|---|---|---|
| logreg__weights | 0.352 +/- 0.048 | 0.730 +/- 0.028 | 0.272 +/- 0.019 | 0.675 +/- 0.048 | 0.388 +/- 0.025 |
| logreg__smote | 0.347 +/- 0.046 | 0.729 +/- 0.028 | 0.271 +/- 0.019 | 0.675 +/- 0.044 | 0.386 +/- 0.024 |
| random_forest__weights | 0.341 +/- 0.050 | 0.713 +/- 0.033 | 0.370 +/- 0.061 | 0.300 +/- 0.040 | 0.330 +/- 0.043 |
| xgboost__weights | 0.318 +/- 0.050 | 0.682 +/- 0.027 | 0.266 +/- 0.027 | 0.445 +/- 0.055 | 0.332 +/- 0.033 |
| random_forest__smote | 0.309 +/- 0.047 | 0.703 +/- 0.032 | 0.301 +/- 0.035 | 0.406 +/- 0.046 | 0.345 +/- 0.035 |
| xgboost__smote | 0.302 +/- 0.052 | 0.687 +/- 0.031 | 0.308 +/- 0.058 | 0.276 +/- 0.056 | 0.290 +/- 0.055 |

Top 2 by PR-AUC: **logreg__weights**, **logreg__smote**.
Statistical tie: the top two are within one std of each other on PR-AUC.

Leaky reference (flawed method, not a candidate):

| Candidate | PR-AUC | ROC-AUC | Precision | Recall | F1 |
|---|---|---|---|---|---|
| LEAKY_REFERENCE_rf_smote_before_cv | 0.909 +/- 0.006 | 0.909 +/- 0.007 | 0.811 +/- 0.014 | 0.847 +/- 0.016 | 0.829 +/- 0.012 |
