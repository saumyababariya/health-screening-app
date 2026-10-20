// Python-compatible number helpers (round(), %g, float(), repr of floats in f-strings).

/** Python round(x, 1): round-half-even on the exact binary value (JS toFixed ties go up). */
export function round1(x) {
  if (!Number.isFinite(x)) return x;
  const t = x * 10;
  // exact tie <=> x is a multiple of 1/4 that is not a multiple of 1/2 (x*10 then ends in exactly .5)
  if (Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {
    const fl = Math.floor(t);
    return (fl % 2 === 0 ? fl : fl + 1) / 10;
  }
  return Number(x.toFixed(1));
}

/** Python f"{x:g}" for the magnitudes used here (|x| in [1e-4, 1e6)). */
export function fmtG(x) {
  const full = Math.abs(x).toPrecision(30); // exact-enough decimal expansion of the double
  const digits = full.replace(".", "").replace(/^0+/, "");
  const tie = digits[6] === "5" && /^0*$/.test(digits.slice(7));
  if (!tie || Number(digits[5]) % 2 === 1) return String(Number(x.toPrecision(6)));
  // exact tie with an even 6th digit: Python rounds half to even, i.e. truncates
  let cut = 0, seen = 0;
  while (seen < 6) { if (/\d/.test(full[cut]) && !(seen === 0 && full[cut] === "0")) seen++; cut++; }
  return String(Math.sign(x) * Number(full.slice(0, cut)));
}

/** Python float(value) for a string/number/boolean. Returns null for null/blank. Throws on non-numeric. */
export function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const s = value.trim();
    if (!s) return null;
    if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
    const m = /^([+-]?)(inf|infinity|nan)$/i.exec(s);
    if (m) return m[2].toLowerCase() === "nan" ? NaN : (m[1] === "-" ? -Infinity : Infinity);
    throw new TypeError("not a number");
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  throw new TypeError("not a number");
}

/** str(float) as used in Python f-strings: 156 -> "156.0", 120.5 -> "120.5". */
export function pyFloat(x) {
  return Number.isInteger(x) && Math.abs(x) < 1e16 ? x.toFixed(1) : String(x);
}
