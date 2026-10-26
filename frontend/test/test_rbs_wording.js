import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..', '..');

console.log('--- Starting Clinically Approved RBS Wording Test Suite ---');

const formContent = readFileSync(join(ROOT, 'frontend', 'src', 'pages', 'ScreeningForm.jsx'), 'utf-8');
const resultContent = readFileSync(join(ROOT, 'frontend', 'src', 'pages', 'ScreeningResult.jsx'), 'utf-8');
const docContent = readFileSync(join(ROOT, 'docs', 'integration_field_mapping.md'), 'utf-8');

let passed = 0;

// 1. Verify exact label on ScreeningForm.jsx
const expectedLabel = 'Random Blood Glucose (RBS)';
assert.ok(
  formContent.includes(expectedLabel),
  `ScreeningForm.jsx must contain exact label "${expectedLabel}"`
);
console.log('✓ [PASS] ScreeningForm.jsx contains exact Random Blood Glucose (RBS) label');
passed++;

// 2. Verify exact helper note beneath the glucose input
const expectedHelperNote =
  'Capillary glucometer reading taken at any time, regardless of when the patient last ate. Do not enter a fasting-only, 2-hour post-meal or glucose-tolerance test result.';
assert.ok(
  formContent.includes(expectedHelperNote),
  `ScreeningForm.jsx must contain exact helper note:\n"${expectedHelperNote}"`
);
console.log('✓ [PASS] ScreeningForm.jsx contains exact approved helper note');
passed++;

// 3. Verify exact disclaimer on ScreeningForm.jsx
const expectedDisclaimer =
  'This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.';
assert.ok(
  formContent.includes(expectedDisclaimer),
  `ScreeningForm.jsx must contain exact clinical disclaimer:\n"${expectedDisclaimer}"`
);
console.log('✓ [PASS] ScreeningForm.jsx contains exact clinical risk disclaimer');
passed++;

// 4. Verify exact disclaimer on ScreeningResult.jsx
assert.ok(
  resultContent.includes(expectedDisclaimer),
  `ScreeningResult.jsx must contain exact clinical disclaimer:\n"${expectedDisclaimer}"`
);
console.log('✓ [PASS] ScreeningResult.jsx contains exact clinical risk disclaimer');
passed++;

// 5. Verify Random Blood Glucose (RBS) in recorded measurements on ScreeningResult.jsx
assert.ok(
  resultContent.includes('Random Blood Glucose (RBS):'),
  'ScreeningResult.jsx must display "Random Blood Glucose (RBS):" in recorded measurements card'
);
console.log('✓ [PASS] ScreeningResult.jsx displays Random Blood Glucose (RBS) in measurements card');
passed++;

// 6. Verify documentation reflects resolved definition
assert.ok(
  docContent.includes('Random Blood Glucose (RBS)'),
  'docs/integration_field_mapping.md must document confirmed RBS definition'
);
assert.ok(
  docContent.includes('Resolved (Clinical Confirmation)'),
  'docs/integration_field_mapping.md must mark measurement definition question as resolved'
);
console.log('✓ [PASS] docs/integration_field_mapping.md records clinical RBS confirmation');
passed++;

console.log(`\nAll RBS wording tests passed! Passed: ${passed}/${passed}`);
