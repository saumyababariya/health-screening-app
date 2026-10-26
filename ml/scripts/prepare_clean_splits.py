"""
Prepare clean (unbalanced, unscaled) train/test splits
======================================================
The processed .pkl files are SMOTE-balanced and scaled, which leaks synthetic
neighbours across cross-validation folds. imblearn's SMOTE.fit_resample returns
the ORIGINAL rows first and appends the synthetic rows (all y=1) after them, so
the first N rows of X_train / y_train are the real training data.

This script recovers those rows, undoes the scaling with the scaler stored in
the same pkl, and saves clean splits to ml/data/splits/. The processed pkl files
are only read, never changed. Run from the repo root:

    python ml/scripts/prepare_clean_splits.py
"""

import os
import joblib
import numpy as np
import pandas as pd

RANDOM_STATE = 42
ROUND_TOL = 1e-6

PROCESSED_DIR = os.path.join("ml", "data", "processed")
SPLITS_DIR = os.path.join("ml", "data", "splits")

# N_ORIGINAL = number of real (pre-SMOTE) training rows at the start of X_train.
# Diabetes: 66,207 rows (6,730 positive). CVD: 3,392 rows (515 positive).
# Expected class counts are checked so a wrong N stops the script.
DATASETS = {
    "diabetes": {
        "n_original": 66207,
        "expected_train_pos": 6730,
        "expected_test": (14869, 1683),
        "target_default": "diabetes",
        # Columns that are whole numbers in the raw data (rounded only if the
        # round-trip error is tiny). bmi is deliberately left as float.
        "integer_like": ["age", "hypertension", "heart_disease", "blood_glucose_level"],
    },
    "cvd": {
        "n_original": 3392,
        "expected_train_pos": 515,
        "expected_test": (719, 129),
        "target_default": "TenYearCHD",
        # Note: CVD values were median-imputed on the train split before this
        # point. The original NaNs are not recoverable; that is acceptable.
        "integer_like": ["age", "sex", "currentSmoker", "cigsPerDay", "BPMeds",
                         "prevalentHyp", "diabetes", "sysBP", "diaBP",
                         "heartRate", "glucose"],
    },
}


def to_array(y):
    y = y.values if isinstance(y, (pd.Series, pd.DataFrame)) else y
    return np.asarray(y).astype(int).ravel()


def recover(X_scaled, scaler, columns, integer_like):
    """Inverse-transform and round only columns whose round-trip error is tiny."""
    X = pd.DataFrame(scaler.inverse_transform(np.asarray(X_scaled)), columns=columns)
    binary_like = [c for c in columns if c in integer_like or c.startswith(("gender_", "smoking_history_"))]
    for col in binary_like:
        err = np.abs(X[col] - X[col].round()).max()
        if err < ROUND_TOL:
            X[col] = X[col].round().astype(int)
        else:
            print(f"  [note] {col}: max round-trip error {err:.2e}, left as float")
    return X


def summarise(name, y_train, y_test, X_train, X_test):
    print(f"\n=== {name} ===")
    print(f"X_train {X_train.shape}  X_test {X_test.shape}")
    for label, y in (("train", y_train), ("test", y_test)):
        neg, pos = int((y == 0).sum()), int((y == 1).sum())
        print(f"  {label}: neg={neg} pos={pos}  neg%={100*neg/len(y):.2f}  pos%={100*pos/len(y):.2f}")


def main():
    os.makedirs(SPLITS_DIR, exist_ok=True)
    for name, cfg in DATASETS.items():
        path = os.path.join(PROCESSED_DIR, f"{name}_processed.pkl")
        print(f"Loading {path}")
        d = joblib.load(path)
        n = cfg["n_original"]
        cols = list(d["encoded_feature_order"])
        scaler = d["scaler"]

        y_all = to_array(d["y_train"])
        y_train, y_test = y_all[:n], to_array(d["y_test"])
        assert int(y_train.sum()) == cfg["expected_train_pos"], "first-N class counts do not match; N is wrong"
        assert (y_all[n:] == 1).all(), "rows after N should all be synthetic positives"
        assert (int((y_test == 0).sum()), int(y_test.sum())) == cfg["expected_test"], "test class counts differ"

        X_train = recover(np.asarray(d["X_train"])[:n], scaler, cols, cfg["integer_like"])
        X_test = recover(d["X_test"], scaler, cols, cfg["integer_like"])

        out = {
            "X_train": X_train,
            "y_train": y_train,
            "X_test": X_test,
            "y_test": y_test,
            "feature_names": cols,
            "target": d.get("target", cfg["target_default"]),
            "random_state": RANDOM_STATE,
            "provenance": (f"recovered from the first {n} rows of the SMOTE-balanced "
                           f"processed pkl; test set untouched."),
        }
        out_path = os.path.join(SPLITS_DIR, f"{name}_split.pkl")
        joblib.dump(out, out_path)
        print(f"Saved {out_path}")
        summarise(name, y_train, y_test, X_train, X_test)


if __name__ == "__main__":
    main()
