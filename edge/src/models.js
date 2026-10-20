// Port of backend/app/ml/portable_models.py (+ rules.py). Pure functions over the exported assets.
const f32 = Math.fround;
const sigmoid = (x) => 1.0 / (1.0 + Math.exp(-x));

export function band(prob, t) {
  if (prob < t.t_screen) return "Low";
  return prob < t.t_high ? "Medium" : "High";
}

/** Hypertension rule: sysBP >= 140 or diaBP >= 90 -> 1. */
export function hypertensionRule(sys, dia, H) {
  return sys >= H.sysThreshold || dia >= H.diaThreshold ? 1 : 0;
}

// numpy.interp with clip at both ends (xs ascending)
function interp(x, xs, ys) {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  const slope = (ys[hi] - ys[lo]) / (xs[hi] - xs[lo]);
  return slope * (x - xs[lo]) + ys[lo]; // same expression as numpy's interp
}

export function prepareDiabetes(D) {
  const T = D.trees;
  return {
    D,
    value: Float32Array.from(T.value), // float32 thresholds and leaf values, as in xgboost
    feat: Int16Array.from(T.feat), left: Int32Array.from(T.left), right: Int32Array.from(T.right),
    defaultLeft: Uint8Array.from(T.defaultLeft), roots: Int32Array.from(T.roots),
    baseMargin: f32(Math.log(T.baseScore / (1 - T.baseScore))),
  };
}

/** Raw (uncalibrated) XGBoost probability, float32 arithmetic like the C++ predictor. */
export function diabetesRaw(P, intake) {
  const D = P.D;
  const { mean, scale } = D.scaler;
  const row = new Float32Array(D.featureNames.length);
  D.featureNames.forEach((name, i) => {
    let v;
    if (name in intake) v = intake[name];
    else { // one-hot column "<field>_<level>"
      const field = Object.keys(D.categoricalInputs).find((f) => name.startsWith(`${f}_`));
      v = intake[field] === name.slice(field.length + 1) ? 1 : 0;
    }
    row[i] = f32((v - mean[i]) / scale[i]); // Float32Array store rounds to float32
  });
  let sum = 0;
  for (let t = 0; t < P.roots.length; t++) {
    let n = P.roots[t];
    while (P.left[n] !== -1) {
      const x = row[P.feat[n]];
      n = Number.isNaN(x) ? (P.defaultLeft[n] ? P.left[n] : P.right[n]) : (x < P.value[n] ? P.left[n] : P.right[n]);
    }
    sum = f32(sum + P.value[n]);
  }
  const margin = f32(P.baseMargin + sum);
  return f32(1.0 / f32(1.0 + f32(Math.exp(-margin))));
}

export function diabetesCalibrate(D, raw) {
  return Math.min(Math.max(interp(raw, D.calibrator.x, D.calibrator.y), 0.0), 1.0);
}

export function cvdRaw(C, intake) {
  let dot = 0;
  C.featureNames.forEach((name, i) => {
    dot += ((intake[name] - C.scaler.mean[i]) / C.scaler.scale[i]) * C.coef[i];
  });
  return sigmoid(dot + C.intercept);
}

export function cvdCalibrate(C, raw) {
  const eps = C.platt.clipEpsilon;
  const p = Math.min(Math.max(raw, eps), 1 - eps);
  return sigmoid(C.platt.slope * Math.log(p / (1 - p)) + C.platt.intercept);
}
