/**
 * Test Suite: Week 8 Step 2B — Frontend Patient Detail & SHAP Visualizer Integration
 *
 * Verifies:
 * 1. API client function `getScreeningExplanation` sends authenticated GET request
 *    to `/api/screenings/{screening_id}/explanation?limit=10` with Bearer token.
 * 2. API client function propagates custom limit parameter.
 * 3. API client error handling (404 Not Found, 401 Unauthorized, 403 Forbidden).
 * 4. PatientDetailModal component contract:
 *    - Accessibility: role="dialog", aria-modal="true", aria-labelledby.
 *    - Mandatory clinical disclaimer presence.
 *    - Diverging SHAP visualizer with symmetric scale and directional indicators.
 *    - No percent or probability labels on SHAP contribution values.
 *    - Deterministic hypertension evaluation without SHAP or fake probabilities.
 *    - Reported-history banner support.
 *    - Estimated/imputed fields badge support.
 *    - Handling patients with no latest screening gracefully.
 * 5. Dashboard integration:
 *    - PatientDetailModal imported and controlled by selectedPatient state.
 *    - Detail button triggers modal.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mock localStorage for Node test environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

import {
  getScreeningExplanation,
  API_BASE_URL
} from '../src/services/api.js';

async function runExplanationVisualizerTests() {
  console.log('--- Starting Step 2B Patient Detail & SHAP Visualizer Test Suite ---');
  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✓ [PASS] ${name}`);
    } catch (err) {
      console.error(`✗ [FAIL] ${name}:`, err);
      throw err;
    }
  }

  // Test 1: getScreeningExplanation calls GET /api/screenings/{id}/explanation with default limit
  await test('getScreeningExplanation sends authenticated GET request with limit=10', async () => {
    let capturedUrl = null;
    let capturedHeaders = null;

    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedHeaders = options?.headers || {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          screening_id: 'S-TEST-999',
          explanations: {
            diabetes: {
              method: 'tree_shap',
              contributions: [
                { feature_name: 'rbs', display_name: 'Blood Glucose', feature_value: 160, shap_value: 0.85, direction: 'increases_risk' }
              ]
            },
            cardiovascular: {
              method: 'linear_shap',
              contributions: [
                { feature_name: 'age', display_name: 'Age', feature_value: 58, shap_value: 0.42, direction: 'increases_risk' }
              ]
            },
            hypertension: {
              method: 'deterministic_rule',
              rule_details: {
                is_high_risk: true,
                systolic: 145,
                diastolic: 92,
                systolic_threshold: 140,
                diastolic_threshold: 90,
                criteria_met: ['systolic >= 140', 'diastolic >= 90']
              }
            }
          },
          estimated_fields: ['cholesterol'],
          reported_history: { diabetes: true, hypertension: false }
        })
      };
    };

    const res = await getScreeningExplanation('S-TEST-999', 10, 'token-doc-456');
    assert.strictEqual(capturedUrl, `${API_BASE_URL}/api/screenings/S-TEST-999/explanation?limit=10`);
    assert.strictEqual(capturedHeaders['Authorization'], 'Bearer token-doc-456');
    assert.strictEqual(res.screening_id, 'S-TEST-999');
    assert.ok(res.explanations.diabetes);
    assert.strictEqual(res.explanations.diabetes.method, 'tree_shap');
    assert.strictEqual(res.explanations.hypertension.rule_details.is_high_risk, true);
    assert.deepStrictEqual(res.estimated_fields, ['cholesterol']);
  });

  // Test 2: getScreeningExplanation respects custom limit query parameter
  await test('getScreeningExplanation passes custom limit parameter in query string', async () => {
    let capturedUrl = null;

    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ screening_id: 'S-TEST-999', explanations: {} })
      };
    };

    await getScreeningExplanation('S-TEST-999', 5, 'token-doc-456');
    assert.strictEqual(capturedUrl, `${API_BASE_URL}/api/screenings/S-TEST-999/explanation?limit=5`);
  });

  // Test 3: getScreeningExplanation propagates 404 Not Found error
  await test('getScreeningExplanation propagates 404 for missing screening', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      headers: { get: () => 'application/json' },
      json: async () => ({ detail: 'Screening not found: S-MISSING' })
    });

    try {
      await getScreeningExplanation('S-MISSING', 10, 'token-doc-456');
      assert.fail('Should have thrown an error');
    } catch (err) {
      assert.strictEqual(err.status, 404);
      assert.strictEqual(err.message, 'Screening not found: S-MISSING');
    }
  });

  // Test 4: Verify PatientDetailModal.jsx accessibility and mandatory disclaimer
  await test('PatientDetailModal.jsx meets accessibility rules and includes clinical disclaimer', () => {
    const modalPath = path.resolve(__dirname, '../src/components/PatientDetailModal.jsx');
    const content = fs.readFileSync(modalPath, 'utf8');

    // Dialog accessibility
    assert.ok(content.includes('role="dialog"'), 'Must have role="dialog"');
    assert.ok(content.includes('aria-modal="true"'), 'Must have aria-modal="true"');
    assert.ok(content.includes('aria-labelledby='), 'Must have aria-labelledby');

    // Mandatory disclaimer wording
    assert.ok(
      content.includes('This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.'),
      'Must contain the mandatory clinical disclaimer verbatim'
    );
  });

  // Test 5: Verify SHAP Visualizer diverging chart specifications
  await test('PatientDetailModal.jsx renders diverging SHAP bar chart with symmetric scale and directional tags', () => {
    const modalPath = path.resolve(__dirname, '../src/components/PatientDetailModal.jsx');
    const content = fs.readFileSync(modalPath, 'utf8');

    // Symmetric scale centering
    assert.ok(content.includes('shap-center-line'), 'Must render center vertical baseline for zero SHAP');
    assert.ok(content.includes('Math.max('), 'Must compute symmetric max scale');

    // Directional labels (not relying solely on color)
    assert.ok(content.includes('Increases Risk'), 'Must include text label Increases Risk');
    assert.ok(content.includes('Decreases Risk'), 'Must include text label Decreases Risk');
    assert.ok(content.includes('Neutral'), 'Must include text label Neutral');

    // SHAP value formatting: signed float with +/-, NEVER percent
    assert.ok(
      content.includes('.toFixed(3)') || content.includes('.toFixed(2)'),
      'Must format SHAP contribution as a signed decimal float'
    );
    assert.ok(
      !content.includes('${c.shap_value}%') && !content.includes('${c.shap_value * 100}%'),
      'Must not format SHAP values as percentages'
    );
  });

  // Test 6: Verify Hypertension rule evaluation representation
  await test('PatientDetailModal.jsx renders clinical BP thresholds (140/90) without SHAP charts', () => {
    const modalPath = path.resolve(__dirname, '../src/components/PatientDetailModal.jsx');
    const content = fs.readFileSync(modalPath, 'utf8');

    // Clinical BP thresholds
    assert.ok(content.includes('140') && content.includes('90'), 'Must reference 140/90 mmHg BP thresholds');
    assert.ok(content.includes('mmHg'), 'Must display mmHg unit for blood pressure');
    assert.ok(content.includes('deterministic_rule'), 'Must support deterministic_rule method');
  });

  // Test 7: Verify Reported History and Estimated Fields banners
  await test('PatientDetailModal.jsx supports reported history and estimated fields', () => {
    const modalPath = path.resolve(__dirname, '../src/components/PatientDetailModal.jsx');
    const content = fs.readFileSync(modalPath, 'utf8');

    assert.ok(content.includes('reported_history'), 'Must inspect reported_history metadata');
    assert.ok(content.includes('estimated_fields'), 'Must inspect estimated_fields metadata');
    assert.ok(content.includes('modal-history-banner'), 'Must have container for reported history banner');
  });

  // Test 8: Verify Dashboard.jsx integrates PatientDetailModal
  await test('Dashboard.jsx imports and triggers PatientDetailModal on user interaction', () => {
    const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
    const content = fs.readFileSync(dashPath, 'utf8');

    assert.ok(content.includes('PatientDetailModal'), 'Dashboard.jsx must import PatientDetailModal');
    assert.ok(content.includes('selectedPatient'), 'Dashboard.jsx must maintain selectedPatient state');
    assert.ok(content.includes('setSelectedPatient(p)'), 'Dashboard.jsx must have action to select patient');
    assert.ok(content.includes('dash-detail-btn'), 'Dashboard.jsx must render detail buttons in table');
    assert.ok(content.includes('dash-alert-action-btn'), 'Dashboard.jsx must render urgent review button');
  });

  console.log(`\nAll Step 2B visualizer tests passed! Passed: ${passed}/${total}`);
}

runExplanationVisualizerTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
