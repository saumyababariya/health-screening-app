# Held-out test evaluation of the frozen final models

This is the first and only evaluation of the final models on the test sets. The models, calibrators and thresholds were frozen before this run (nothing was retrained, recalibrated or re-thresholded). All ranges are 95% bootstrap intervals (2000 resamples of test rows).

## Diabetes

Test set: 16552 people, 1683 with the condition (10.2%).

### Old model vs new model

| Metric | Old model (Random Forest on SMOTE data, cut-off 0.5) | New model (frozen) |
|---|---|---|
| ROC-AUC | 0.899 (0.891 to 0.907) | 0.928 (0.922 to 0.934) |
| PR-AUC | 0.671 (0.652 to 0.691) | 0.719 (0.701 to 0.738) |
| Recall | 54.3% (51.9% to 56.8%) at 0.5 | 83.5% (81.8% to 85.3%) at t_screen |
| Precision | 59.5% (57.2% to 61.9%) at 0.5 | 38.5% (37.0% to 40.0%) at t_screen |

Paired difference (new minus old): ROC-AUC 0.029 (0.025 to 0.034); PR-AUC 0.048 (0.039 to 0.058). The ROC-AUC interval excludes zero.
The old and new models use different cut-offs, so recall and precision are not like-for-like; the AUCs are the fair comparison.

### New model: test metrics

| Metric | Value (95% CI) |
|---|---|
| ROC-AUC | 0.928 (0.922 to 0.934) |
| PR-AUC | 0.719 (0.701 to 0.738) |
| Brier score | 0.0476 (0.0453 to 0.0501) |
| Calibration error (ECE, 10 bins) | 0.0050 (0.0035 to 0.0091) |

| At cut-off | Recall | Precision | Specificity | F1 | Share flagged | TP / FP / FN / TN |
|---|---|---|---|---|---|---|
| t_screen = 0.13 | 83.5% (81.8% to 85.3%) | 38.5% (37.0% to 40.0%) | 84.9% | 0.527 | 22.1% | 1406 / 2247 / 277 / 12622 |
| t_high = 0.21 | 68.4% (66.2% to 70.7%) | 53.4% (51.4% to 55.5%) | 93.2% | 0.600 | 13.0% | 1151 / 1004 / 532 / 13865 |

### Risk bands on the test set

| Band | Share of people | Observed rate (test) | Observed rate (out-of-fold) |
|---|---|---|---|
| Low | 77.9% | 2.1% | 2.5% |
| Medium | 9.1% | 17.0% | 16.5% |
| High | 13.0% | 53.4% | 53.2% |

### In the field

Using the screening cut-off (t_screen = 0.13), the model flags **22.1%** of screened adults and catches **83.5%** of true cases (range 81.8% to 85.3%). Of the people flagged, 38.5% truly have the condition. The High band (t_high = 0.21) is 13.0% of people, of whom 53.4% truly have the condition.

### Does the test result match the out-of-fold expectation?

| Quantity | Out-of-fold (training) | Test | Out-of-fold value inside test 95% CI? |
|---|---|---|---|
| Recall at t_screen | 0.812 | 0.835 | NO |
| Precision at t_screen | 0.375 | 0.385 | yes |
| Recall at t_high | 0.659 | 0.684 | NO |
| Precision at t_high | 0.532 | 0.534 | yes |
| PR-AUC | 0.710 | 0.719 | yes |

Some out-of-fold estimates fall OUTSIDE the test intervals (marked NO), so the test result differs from what cross-validation predicted. Nothing was adjusted; this is reported as found.

## CVD (10-year heart disease)

Test set: 848 people, 129 with the condition (15.2%).

### Old model vs new model

| Metric | Old model (Random Forest on SMOTE data, cut-off 0.5) | New model (frozen) |
|---|---|---|
| ROC-AUC | 0.631 (0.581 to 0.685) | 0.702 (0.656 to 0.751) |
| PR-AUC | 0.244 (0.194 to 0.324) | 0.302 (0.240 to 0.384) |
| Recall | 17.8% (11.8% to 25.0%) at 0.5 | 65.1% (56.6% to 73.4%) at t_screen |
| Precision | 26.7% (17.9% to 36.8%) at 0.5 | 25.1% (20.9% to 30.1%) at t_screen |

Paired difference (new minus old): ROC-AUC 0.071 (0.032 to 0.109); PR-AUC 0.058 (0.001 to 0.113). The ROC-AUC interval excludes zero.
The old and new models use different cut-offs, so recall and precision are not like-for-like; the AUCs are the fair comparison.

### New model: test metrics

| Metric | Value (95% CI) |
|---|---|
| ROC-AUC | 0.702 (0.656 to 0.751) |
| PR-AUC | 0.302 (0.240 to 0.384) |
| Brier score | 0.1208 (0.1052 to 0.1365) |
| Calibration error (ECE, 5 bins) | 0.0183 (0.0103 to 0.0457) |

| At cut-off | Recall | Precision | Specificity | F1 | Share flagged | TP / FP / FN / TN |
|---|---|---|---|---|---|---|
| t_screen = 0.14 | 65.1% (56.6% to 73.4%) | 25.1% (20.9% to 30.1%) | 65.2% | 0.363 | 39.4% | 84 / 250 / 45 / 469 |
| t_high = 0.28 | 27.1% (20.0% to 35.2%) | 33.0% (24.5% to 42.5%) | 90.1% | 0.298 | 12.5% | 35 / 71 / 94 / 648 |

### Risk bands on the test set

| Band | Share of people | Observed rate (test) | Observed rate (out-of-fold) |
|---|---|---|---|
| Low | 60.6% | 8.8% | 7.5% |
| Medium | 26.9% | 21.5% | 21.8% |
| High | 12.5% | 33.0% | 35.3% |

### In the field

Using the screening cut-off (t_screen = 0.14), the model flags **39.4%** of screened adults and catches **65.1%** of true cases (range 56.6% to 73.4%). Of the people flagged, 25.1% truly have the condition. The High band (t_high = 0.28) is 12.5% of people, of whom 33.0% truly have the condition.

### Does the test result match the out-of-fold expectation?

| Quantity | Out-of-fold (training) | Test | Out-of-fold value inside test 95% CI? |
|---|---|---|---|
| Recall at t_screen | 0.715 | 0.651 | yes |
| Precision at t_screen | 0.259 | 0.251 | yes |
| Recall at t_high | 0.295 | 0.271 | yes |
| Precision at t_high | 0.353 | 0.330 | yes |
| PR-AUC | 0.345 | 0.302 | yes |

All out-of-fold estimates fall inside the test intervals, so the test result agrees with what cross-validation predicted.

## Caveats

- CVD has only 129 positive cases in the test set, so its intervals are wide; CVD discrimination is modest.
- Out-of-fold numbers come from the training data; the test set is a single sample, so some difference is expected from chance alone.
- This is a screening aid, not a diagnosis. People in the Low band can still have the condition (see observed rates).
- CVD inputs were median-imputed before modelling (see docs/ml_data_lineage.md).
- Figures: skipped (matplotlib is not installed)
