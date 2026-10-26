import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..', '..');

console.log('--- Starting Edge Scorer Parity Test Suite ---');

const SYNC_FILES = [
  { name: 'adapter.js', canon: join(ROOT, 'edge', 'src', 'adapter.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'adapter.js') },
  { name: 'errors.js', canon: join(ROOT, 'edge', 'src', 'errors.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'errors.js') },
  { name: 'index.js', canon: join(ROOT, 'edge', 'src', 'index.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'index.js') },
  { name: 'models.js', canon: join(ROOT, 'edge', 'src', 'models.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'models.js') },
  { name: 'pyfmt.js', canon: join(ROOT, 'edge', 'src', 'pyfmt.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'pyfmt.js') },
  { name: 'scorer.js', canon: join(ROOT, 'edge', 'src', 'scorer.js'), fe: join(ROOT, 'frontend', 'src', 'edge', 'scorer.js') },
  { name: 'edge_models.json', canon: join(ROOT, 'edge', 'assets', 'edge_models.json'), fe: join(ROOT, 'frontend', 'src', 'edge', 'edge_models.json') },
];

let passed = 0;

// 1. Verify canonical files exist
for (const f of SYNC_FILES) {
  assert(existsSync(f.canon), `Canonical source file must exist: ${f.canon}`);
  assert(existsSync(f.fe), `Frontend edge file must exist: ${f.fe}`);
}
console.log('✓ [PASS] All canonical and frontend edge files exist on disk');
passed++;

// 2. Verify bit-for-bit identity between edge/ and frontend/src/edge/
for (const f of SYNC_FILES) {
  const canonBuf = readFileSync(f.canon);
  const feBuf = readFileSync(f.fe);
  assert(canonBuf.equals(feBuf), `Drift detected: ${f.name} in frontend/src/edge/ differs from canonical source in edge/`);
}
console.log(`✓ [PASS] All ${SYNC_FILES.length} frontend edge files match canonical sources byte-for-byte`);
passed++;

// 3. Functional verification of evaluateEdgeRisk
const { evaluateEdgeRisk, getScorer } = await import('../src/services/edgeScorer.js');

assert(typeof getScorer === 'function', 'getScorer must be a function');
assert(typeof evaluateEdgeRisk === 'function', 'evaluateEdgeRisk must be a function');

const validScreening = {
  age: 45,
  gender: 'male',
  smoking_history: 'never',
  systolic_bp: 120,
  diastolic_bp: 80,
  blood_glucose: 110,
  bmi: 24.5,
  height: 175,
  weight: 75,
  on_bp_medication: 'no',
  prev_cvd: 'no'
};

const result = evaluateEdgeRisk(validScreening);
assert(result !== null, 'evaluateEdgeRisk must return a result for valid screening');
assert(result.hypertension && typeof result.hypertension.riskLevel === 'string', 'Must produce hypertension card');
assert(result.diabetes && typeof result.diabetes.riskLevel === 'string', 'Must produce diabetes card');
assert(result.cvd && typeof result.cvd.riskLevel === 'string', 'Must produce cvd card');
assert(result.meta && result.meta.source === 'edge', 'Meta source must be "edge"');
assert(result.meta.explanationPending === true, 'Explanation pending must be true on edge result');
console.log('✓ [PASS] evaluateEdgeRisk produces valid offline screening cards and metadata');
passed++;

// 4. Verification of error handling
const emptyResult = evaluateEdgeRisk({});
assert.strictEqual(emptyResult, null, 'evaluateEdgeRisk must return null on missing fields');

const underageResult = evaluateEdgeRisk({ ...validScreening, age: 15 });
assert.strictEqual(underageResult, null, 'evaluateEdgeRisk must return null on ineligible age (<18)');
console.log('✓ [PASS] evaluateEdgeRisk handles edge validation errors safely without throwing');
passed++;

console.log(`\nAll edge parity tests passed! Passed: ${passed}/${passed}`);
