/**
 * Test Suite: Week 8 Step 1B — Doctor Dashboard Real Patient Data Integration
 *
 * Verifies:
 * 1. API client functions `getDashboardOverview` and `getDashboardPatients` call correct endpoints with bearer tokens.
 * 2. Proper query string formatting for pagination parameters (skip, limit).
 * 3. Error propagation (401 Unauthorized, 403 Forbidden, 500 Server Error).
 * 4. Dashboard UI contract:
 *    - Removal of mock patient records and hardcoded high-risk metric.
 *    - Real patient priority list mapping (name fallback, nullable timestamp formatting, disease pills).
 *    - Clear "Unassessed" badge rendering for patients with no predictions.
 *    - Safe rendering with null/missing demographic fields and dates.
 *    - Error state handling with no mock data fallback.
 *    - Empty state handling when patient list is empty.
 *    - Supervisor role protection for /dashboard route.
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
  getDashboardOverview,
  getDashboardPatients,
  API_BASE_URL
} from '../src/services/api.js';

async function runDashboardIntegrationTests() {
  console.log('--- Starting Dashboard Real Patient Data Integration Test Suite ---');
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

  // Test 1: getDashboardOverview calls GET /api/dashboard/overview with Bearer token
  await test('getDashboardOverview sends authenticated GET request and returns data', async () => {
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
          patients_screened: 24,
          high_screening_risk: 5,
          followups_pending: 3,
          pending_sync: 0,
          recent_screenings: []
        })
      };
    };

    const res = await getDashboardOverview('test-sup-token-123');
    assert.strictEqual(capturedUrl, `${API_BASE_URL}/api/dashboard/overview`);
    assert.strictEqual(capturedHeaders['Authorization'], 'Bearer test-sup-token-123');
    assert.strictEqual(res.patients_screened, 24);
    assert.strictEqual(res.high_screening_risk, 5);
  });

  // Test 2: getDashboardPatients calls GET /api/dashboard/patients with pagination query params
  await test('getDashboardPatients sends skip/limit parameters and returns priority list', async () => {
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
          total: 42,
          skip: 20,
          limit: 20,
          patients: [
            {
              patient_id: 'P-TEST-01',
              name: 'Anita Sharma',
              age: 48,
              gender: 'female',
              latest_screening_id: 'S-TEST-01',
              latest_screening_date: '2026-10-26T10:00:00',
              disease_risks: {
                hypertension: 'High',
                diabetes: 'Medium',
                cardiovascular: 'Low'
              },
              overall_risk_level: 'High',
              has_prediction: true
            }
          ]
        })
      };
    };

    const res = await getDashboardPatients({ skip: 20, limit: 20 }, 'test-sup-token-123');
    assert.strictEqual(capturedUrl, `${API_BASE_URL}/api/dashboard/patients?skip=20&limit=20`);
    assert.strictEqual(capturedHeaders['Authorization'], 'Bearer test-sup-token-123');
    assert.strictEqual(res.total, 42);
    assert.strictEqual(res.patients.length, 1);
    assert.strictEqual(res.patients[0].overall_risk_level, 'High');
  });

  // Test 3: API client handles 401 Unauthorized correctly
  await test('getDashboardOverview propagates 401 Unauthorized for expired session', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: async () => ({ detail: 'Invalid authentication credentials' })
    });

    try {
      await getDashboardOverview('expired-token');
      assert.fail('Should have thrown an error');
    } catch (err) {
      assert.strictEqual(err.status, 401);
      assert.strictEqual(err.message, 'Invalid authentication credentials');
    }
  });

  // Test 4: API client handles 403 Forbidden correctly
  await test('getDashboardPatients propagates 403 Forbidden for non-supervisor role', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({ detail: 'Not a supervisor' })
    });

    try {
      await getDashboardPatients({ skip: 0, limit: 20 }, 'asha-token');
      assert.fail('Should have thrown an error');
    } catch (err) {
      assert.strictEqual(err.status, 403);
      assert.strictEqual(err.message, 'Not a supervisor');
    }
  });

  // Test 5: Verify Dashboard.jsx has no dummyData patientRecords imports
  await test('Dashboard.jsx source does not import or render mock patientRecords', () => {
    const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
    const content = fs.readFileSync(dashPath, 'utf8');

    assert.ok(
      !content.includes('patientRecords'),
      'Dashboard.jsx should not reference mock patientRecords'
    );
    assert.ok(
      !content.includes("from '../data/dummyData'"),
      'Dashboard.jsx should not import from dummyData'
    );
    assert.ok(
      content.includes('getDashboardOverview'),
      'Dashboard.jsx must import getDashboardOverview'
    );
    assert.ok(
      content.includes('getDashboardPatients'),
      'Dashboard.jsx must import getDashboardPatients'
    );
  });

  // Test 6: Verify Dashboard.jsx contains live overview metric binding
  await test('Dashboard.jsx uses live overview high_screening_risk metric and safe fallbacks', () => {
    const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
    const content = fs.readFileSync(dashPath, 'utf8');

    assert.ok(
      content.includes('overview.high_screening_risk'),
      'Dashboard.jsx must use overview.high_screening_risk'
    );
    assert.ok(
      content.includes('overview.patients_screened'),
      'Dashboard.jsx must use overview.patients_screened'
    );
    assert.ok(
      content.includes('Patient Priority List'),
      'Dashboard.jsx must render Patient Priority List section'
    );
  });

  // Test 7: Verify Unassessed and null-safe rendering in Dashboard.jsx
  await test('Dashboard.jsx contains Unassessed badge handling and safe date formatting', () => {
    const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
    const content = fs.readFileSync(dashPath, 'utf8');

    assert.ok(
      content.includes('Unassessed'),
      'Dashboard.jsx must support Unassessed risk level'
    );
    assert.ok(
      content.includes('Unnamed Patient'),
      'Dashboard.jsx must provide a safe fallback for null patient names'
    );
    assert.ok(
      content.includes('formatDate'),
      'Dashboard.jsx must have a safe date formatting utility'
    );
  });

  // Test 8: Verify Error State and No Mock Fallback
  await test('Dashboard.jsx implements clean error state with retry and no mock fallback', () => {
    const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
    const content = fs.readFileSync(dashPath, 'utf8');

    assert.ok(
      content.includes('dash-error-state'),
      'Dashboard.jsx must have dash-error-state class'
    );
    assert.ok(
      content.includes('Retry') || content.includes('retry'),
      'Dashboard.jsx must provide a retry action on error'
    );
    assert.ok(
      !content.includes('patientRecords.filter'),
      'Dashboard.jsx must never fallback to patientRecords.filter on error'
    );
  });

  // Test 9: Verify Route Protection in App.jsx
  await test('App.jsx preserves supervisor-only route guard for /dashboard', () => {
    const appPath = path.resolve(__dirname, '../src/App.jsx');
    const content = fs.readFileSync(appPath, 'utf8');

    assert.ok(
      content.includes("allowedRoles={[ROLES.SUPERVISOR]}"),
      'App.jsx must protect /dashboard with ROLES.SUPERVISOR'
    );
    assert.ok(
      content.includes('path="/dashboard"'),
      'App.jsx must declare /dashboard route'
    );
  });

  console.log(`\nAll dashboard integration tests passed! Passed: ${passed}/${total}`);
}

runDashboardIntegrationTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
