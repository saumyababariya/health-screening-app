import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { createScorer, EdgeScoreError } from "../src/index.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const assets = read("../assets/edge_models.json");
const golden = read("./golden_screenings.json");
const scorer = createScorer(assets);
const TOL = 1e-6;
const T = { diabetes: assets.diabetes.thresholds, cvd: assets.cvd.thresholds };

const ok = golden.cases.filter((c) => c.expect.cards);
const bad = golden.cases.filter((c) => c.expect.error);

// A case may differ in rendering only if an unrounded value sits within TOL of a rounding boundary or band threshold.
function nearBoundary(key, p) {
  const pct = p * 100;
  const tenths = pct * 10;
  const nearHalfTenth = Math.abs(tenths - Math.floor(tenths) - 0.5) * 0.1 < TOL * 100;
  const nearLabel = Math.abs(pct - 1) < TOL * 100 || Math.abs(pct - 99) < TOL * 100 ||
    Math.abs(pct - Math.floor(pct) - 0.5) < TOL * 100;
  const nearBand = [T[key].t_screen, T[key].t_high].some((t) => Math.abs(p - t) < TOL);
  return nearHalfTenth || nearLabel || nearBand;
}

test("parity with the Python adapter + predictor over all golden cases", () => {
  const maxDiff = { diabetes: 0, cvd: 0 };
  const exemptions = [];
  let bandMismatch = 0;
  for (const c of ok) {
    const raw = scorer.scoreRaw(c.input);
    const out = scorer.score(c.input);
    const exp = c.expect;
    for (const k of ["diabetes", "cvd"]) {
      const d = Math.abs(raw[k].probability - exp.raw[k]);
      maxDiff[k] = Math.max(maxDiff[k], d);
      assert.ok(d <= TOL, `${c.name}: ${k} probability diff ${d}`);
      if (raw[k].band !== exp.raw[`${k}Band`] || out[k].riskLevel !== exp.cards[k].riskLevel) {
        bandMismatch++;
        if (!nearBoundary(k, exp.raw[k])) assert.fail(`${c.name}: ${k} band ${out[k].riskLevel} != ${exp.cards[k].riskLevel}`);
        exemptions.push(`${c.name}:${k}:band`);
      }
    }
    const meta = { ...out.meta };
    assert.equal(meta.source, "edge");
    assert.equal(meta.explanationPending, true);
    delete meta.source;
    delete meta.explanationPending;
    assert.deepEqual(meta, exp.meta, `${c.name}: meta`);
    for (const k of ["hypertension", "diabetes", "cvd"]) {
      try {
        assert.deepStrictEqual(out[k], exp.cards[k]);
      } catch (e) {
        const p = k === "hypertension" ? null : exp.raw[k];
        if (p === null || !nearBoundary(k, p)) throw new Error(`${c.name}: card ${k} differs\n${e.message}`);
        exemptions.push(`${c.name}:${k}:render`);
      }
    }
  }
  console.log(`# cases=${ok.length} maxAbsDiff diabetes=${maxDiff.diabetes.toExponential(2)} cvd=${maxDiff.cvd.toExponential(2)}`);
  console.log(`# band mismatches=${bandMismatch} exemptions=${exemptions.length} ${exemptions.join(", ")}`);
});

test("error cases give the same code and fields", () => {
  assert.ok(bad.length >= 20);
  for (const c of bad) {
    assert.throws(() => scorer.score(c.input), (e) => {
      assert.ok(e instanceof EdgeScoreError, c.name);
      assert.equal(e.code, c.expect.error.code, c.name);
      assert.deepEqual(e.fields, c.expect.error.fields, c.name);
      return true;
    }, c.name);
  }
});

test("input is not mutated and scoring is deterministic", () => {
  for (const c of golden.cases.slice(0, 120)) {
    const before = JSON.stringify(c.input);
    let a, b;
    try { a = scorer.score(c.input); b = scorer.score(c.input); } catch { a = b = null; }
    assert.equal(JSON.stringify(c.input), before, c.name);
    assert.deepEqual(a, b, c.name);
  }
});

test("server-shaped output: factors, meta, probability scale", () => {
  const r = scorer.score(ok[0].input);
  assert.deepEqual(Object.keys(r).sort(), ["cvd", "diabetes", "hypertension", "meta"]);
  assert.deepEqual(r.diabetes.factors, []);
  assert.deepEqual(r.cvd.factors, []);
  assert.equal(r.meta.explanationPending, true);
  assert.equal(r.hypertension.probability, null);
});

test("asset sanity", () => {
  assert.match(assets.version, /^\d+\.\d+\.\d+$/);
  assert.equal(assets.modelVersion, "2.0.0");
  for (const f of ["diabetes_xgb.json", "diabetes_meta.json", "cvd_meta.json"]) {
    assert.match(assets.sources[f], /^[0-9a-f]{64}$/, f);
  }
  assert.equal(assets.diabetes.trees.roots.length, 300);
});

test("performance", () => {
  const t0 = performance.now();
  const s = createScorer(JSON.parse(readFileSync(new URL("../assets/edge_models.json", import.meta.url), "utf8")));
  const loadMs = performance.now() - t0;
  const inputs = ok.map((c) => c.input);
  for (let i = 0; i < 200; i++) s.score(inputs[i % inputs.length]); // warm-up
  const times = [];
  for (let i = 0; i < 2000; i++) {
    const t = performance.now();
    s.score(inputs[i % inputs.length]);
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const median = times[times.length >> 1];
  console.log(`# load+parse+prepare ${loadMs.toFixed(1)} ms; score() median ${median.toFixed(3)} ms, max ${times.at(-1).toFixed(3)} ms`);
  assert.ok(median < 5, `median ${median} ms`);
});

test("rounding matches Python round(x, 1) incl. exact .x5 ties", async () => {
  const { round1 } = await import("../src/pyfmt.js");
  assert.ok(golden.rounding.length > 2000);
  for (const [x, want] of golden.rounding) assert.equal(round1(x), want, `round1(${x})`);
});
