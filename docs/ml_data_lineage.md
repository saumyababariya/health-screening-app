# ML Data Lineage: Clean Train/Test Splits

## Why the processed files cannot be used for cross-validation
`ml/data/processed/diabetes_processed.pkl` and `cvd_processed.pkl` are **SMOTE-balanced and scaled**
(diabetes train 118,954 rows, CVD train 5,754 rows, both exactly 50/50). SMOTE invents new positive
rows by interpolating between real positive neighbours. If we cross-validate on this data, a synthetic
row can land in a validation fold while its real "parents" sit in the training fold. The model has
effectively seen the answer, so CV scores are too high. This is why CVD CV recall was about 0.88
while test recall was only 0.18.

## How the original rows were recovered
`imblearn` SMOTE `fit_resample` returns the **original rows first**, then appends the synthetic rows
(all with label 1). So the first N rows of `X_train` are the real training data:

| Dataset  | N (real rows) | Positives | Prevalence |
|----------|---------------|-----------|------------|
| Diabetes | 66,207        | 6,730     | 10.17%     |
| CVD      | 3,392         | 515       | 15.18%     |

Then the scaling is undone with the scaler stored in the same pkl (`scaler.inverse_transform`),
which gives real units back. Column names come from `encoded_feature_order`.
The script is `ml/scripts/prepare_clean_splits.py`; outputs are `ml/data/splits/diabetes_split.pkl`
and `cvd_split.pkl`.

## How the tests proved N is correct
`ml/tests/test_clean_splits.py` checks that:
- the class counts in the first N rows match exactly, and every row after N has label 1;
- after un-scaling, the binary and one-hot columns in the first N rows are exactly 0 or 1;
- in the discarded rows after N, some of those values are fractional (SMOTE interpolation),
  so the cutoff is exactly where the real data ends;
- one-hot groups sum to 1 per row, ranges are plausible, and the processed pkl files are unchanged
  (size and SHA-256).

## Test sets
The test sets were never resampled. They are the same split as the Colab notebook
(80/20, stratified, `random_state=42`) and are only un-scaled, not changed
(diabetes 16,552 rows; CVD 848 rows).

## Limits
- **CVD missing values:** the original NaNs were already filled with training medians before the
  processed file was saved. They cannot be recovered. This is acceptable, but note that some rows
  carry median values instead of "missing".
- **Scalers:** the diabetes and CVD scalers were fitted on SMOTE-balanced data. We use them only to
  invert the scaling. Later pipelines should refit scaling (and any resampling) **inside each CV
  fold**, on the training part of that fold only.
- `sysBP` and `diaBP` in CVD contain genuine half-values (e.g. 142.5), so they are left as floats.
