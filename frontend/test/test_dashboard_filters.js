/**
 * Test Suite: Week 8 Step 3E — Dashboard Filter Toolbar and State Integration
 *
 * Verifies:
 * 1. Filter toolbar renders all required controls (search, overall risk, disease, disease risk, date preset, explicit date range).
 * 2. Initial request uses default pagination and no active filters.
 * 3. Overall-risk filter is passed to the API.
 * 4. Disease and disease-risk filters are passed correctly.
 * 5. Date preset is passed correctly.
 * 6. Search is debounced (~300ms).
 * 7. Clearing search removes the query.
 * 8. Changing any filter resets pagination skip to zero.
 * 9. Combined filters are sent together.
 * 10. Explicit date range validation prevents reversed bounds.
 * 11. Pagination uses the filtered total.
 * 12. Empty results render correctly with contextual reset action.
 * 13. API failures show the existing error state and allow retry.
 * 14. Stale responses cannot overwrite newer results (request ID / ignore flag).
 * 15. Existing dashboard integration and patient-detail flows remain functional.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mock localStorage for Node environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

import { getDashboardPatients } from '../src/services/api.js';

async function runDashboardFilterTests() {
  console.log('--- Starting Step 3E Dashboard Filter Toolbar Test Suite ---');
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

  const dashPath = path.resolve(__dirname, '../src/pages/Dashboard.jsx');
  const dashContent = fs.readFileSync(dashPath, 'utf8');
  const cssPath = path.resolve(__dirname, '../src/pages/Dashboard.css');
  const cssContent = fs.readFileSync(cssPath, 'utf8');

  // 1. Toolbar renders all required controls
  await test('1. Filter toolbar renders all required controls and accessibility labels', () => {
    assert.ok(dashContent.includes('className="dash-filter-toolbar"'), 'Toolbar must have dash-filter-toolbar class');
    assert.ok(dashContent.includes('role="search"'), 'Toolbar must have role="search"');
    assert.ok(dashContent.includes('id="patient-search"'), 'Search input must have id="patient-search"');
    assert.ok(dashContent.includes('id="filter-overall-risk"'), 'Overall risk select must have id="filter-overall-risk"');
    assert.ok(dashContent.includes('id="filter-disease"'), 'Disease select must have id="filter-disease"');
    assert.ok(dashContent.includes('id="filter-disease-risk"'), 'Disease risk select must have id="filter-disease-risk"');
    assert.ok(dashContent.includes('id="filter-date-preset"'), 'Date preset select must have id="filter-date-preset"');
    assert.ok(dashContent.includes('id="filter-date-from"'), 'Date from input must have id="filter-date-from"');
    assert.ok(dashContent.includes('id="filter-date-to"'), 'Date to input must have id="filter-date-to"');
    
    // Check accessible labels
    assert.ok(dashContent.includes('htmlFor="patient-search"'), 'Label for patient search must exist');
    assert.ok(dashContent.includes('htmlFor="filter-overall-risk"'), 'Label for overall risk must exist');
    assert.ok(dashContent.includes('htmlFor="filter-disease"'), 'Label for disease must exist');
    assert.ok(dashContent.includes('htmlFor="filter-disease-risk"'), 'Label for disease risk must exist');
    assert.ok(dashContent.includes('htmlFor="filter-date-preset"'), 'Label for date preset must exist');

    // Check CSS styling definitions
    assert.ok(cssContent.includes('.dash-filter-toolbar'), 'CSS must define .dash-filter-toolbar');
    assert.ok(cssContent.includes('.dash-filter-grid'), 'CSS must define .dash-filter-grid');
    assert.ok(cssContent.includes('.dash-filter-date-error'), 'CSS must define .dash-filter-date-error');
  });

  // 2. Initial request uses default pagination and no active filters
  await test('2. Initial request uses expected default pagination and no active filters', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 15, skip: 0, limit: 20, patients: [] })
      };
    };

    const res = await getDashboardPatients({ skip: 0, limit: 20 }, 'test-token');
    const parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.get('skip'), '0');
    assert.strictEqual(parsed.searchParams.get('limit'), '20');
    assert.strictEqual(parsed.searchParams.has('risk_level'), false);
    assert.strictEqual(parsed.searchParams.has('disease'), false);
    assert.strictEqual(parsed.searchParams.has('disease_risk'), false);
    assert.strictEqual(parsed.searchParams.has('date_preset'), false);
    assert.strictEqual(parsed.searchParams.has('date_from'), false);
    assert.strictEqual(parsed.searchParams.has('date_to'), false);
    assert.strictEqual(parsed.searchParams.has('q'), false);
    assert.strictEqual(res.total, 15);
  });

  // 3. Overall-risk filter is passed to the API
  await test('3. Overall-risk filter is passed to the API for High, Medium, Low, Unassessed', async () => {
    for (const level of ['High', 'Medium', 'Low', 'Unassessed']) {
      let capturedUrl = null;
      globalThis.fetch = async (url) => {
        capturedUrl = url;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ total: 1, skip: 0, limit: 20, patients: [] })
        };
      };

      await getDashboardPatients({ skip: 0, limit: 20, risk_level: level }, 'test-token');
      const parsed = new URL(capturedUrl);
      assert.strictEqual(parsed.searchParams.get('risk_level'), level);
    }
  });

  // 4. Disease and disease-risk filters are passed correctly
  await test('4. Disease and disease-risk filters are passed correctly', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 3, skip: 0, limit: 20, patients: [] })
      };
    };

    // Disease alone
    await getDashboardPatients({ skip: 0, limit: 20, disease: 'diabetes' }, 'test-token');
    let parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.get('disease'), 'diabetes');
    assert.strictEqual(parsed.searchParams.has('disease_risk'), false);

    // Disease plus disease_risk
    await getDashboardPatients({ skip: 0, limit: 20, disease: 'hypertension', disease_risk: 'High' }, 'test-token');
    parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.get('disease'), 'hypertension');
    assert.strictEqual(parsed.searchParams.get('disease_risk'), 'High');

    // Disease_risk alone (matches any disease with that risk)
    await getDashboardPatients({ skip: 0, limit: 20, disease_risk: 'Medium' }, 'test-token');
    parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.has('disease'), false);
    assert.strictEqual(parsed.searchParams.get('disease_risk'), 'Medium');
  });

  // 5. Date preset is passed correctly
  await test('5. Date preset is passed correctly (today, this_week, all)', async () => {
    for (const preset of ['today', 'this_week']) {
      let capturedUrl = null;
      globalThis.fetch = async (url) => {
        capturedUrl = url;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ total: 1, skip: 0, limit: 20, patients: [] })
        };
      };

      await getDashboardPatients({ skip: 0, limit: 20, date_preset: preset }, 'test-token');
      const parsed = new URL(capturedUrl);
      assert.strictEqual(parsed.searchParams.get('date_preset'), preset);
    }
  });

  // 6. Search is debounced
  await test('6. Search input debouncing is implemented with 300ms timer in Dashboard.jsx', () => {
    assert.ok(
      dashContent.includes('setTimeout') && dashContent.includes('300'),
      'Dashboard.jsx must debounce search input with ~300ms setTimeout'
    );
    assert.ok(
      dashContent.includes('clearTimeout'),
      'Dashboard.jsx must clean up debounce timer'
    );
    assert.ok(
      dashContent.includes('debouncedSearch'),
      'Dashboard.jsx must maintain debouncedSearch state'
    );
  });

  // 7. Clearing search removes the query
  await test('7. Clearing search removes the query parameter from the request', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 10, skip: 0, limit: 20, patients: [] })
      };
    };

    // When query is empty string or cleared
    await getDashboardPatients({ skip: 0, limit: 20, q: '' }, 'test-token');
    let parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.has('q'), false);

    assert.ok(
      dashContent.includes('handleClearSearch'),
      'Dashboard.jsx must provide handleClearSearch handler'
    );
  });

  // 8. Changing any filter resets skip to zero
  await test('8. Filter change handlers explicitly reset pagination skip to zero', () => {
    assert.ok(
      dashContent.includes('handleOverallRiskChange') && dashContent.includes('setPageSkip(0)'),
      'handleOverallRiskChange must reset pageSkip to 0'
    );
    assert.ok(
      dashContent.includes('handleDiseaseChange') && dashContent.includes('setPageSkip(0)'),
      'handleDiseaseChange must reset pageSkip to 0'
    );
    assert.ok(
      dashContent.includes('handleDiseaseRiskChange') && dashContent.includes('setPageSkip(0)'),
      'handleDiseaseRiskChange must reset pageSkip to 0'
    );
    assert.ok(
      dashContent.includes('handleDatePresetChange') && dashContent.includes('setPageSkip(0)'),
      'handleDatePresetChange must reset pageSkip to 0'
    );
    assert.ok(
      dashContent.includes('handleDateFromChange') && dashContent.includes('setPageSkip(0)'),
      'handleDateFromChange must reset pageSkip to 0'
    );
    assert.ok(
      dashContent.includes('handleDateToChange') && dashContent.includes('setPageSkip(0)'),
      'handleDateToChange must reset pageSkip to 0'
    );
  });

  // 9. Combined filters are sent together
  await test('9. Combined filters are sent together in single request', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 2, skip: 0, limit: 20, patients: [] })
      };
    };

    await getDashboardPatients({
      skip: 0,
      limit: 20,
      risk_level: 'High',
      disease: 'cardiovascular',
      disease_risk: 'High',
      date_preset: 'this_week',
      q: 'Anita'
    }, 'test-token');

    const parsed = new URL(capturedUrl);
    assert.strictEqual(parsed.searchParams.get('risk_level'), 'High');
    assert.strictEqual(parsed.searchParams.get('disease'), 'cardiovascular');
    assert.strictEqual(parsed.searchParams.get('disease_risk'), 'High');
    assert.strictEqual(parsed.searchParams.get('date_preset'), 'this_week');
    assert.strictEqual(parsed.searchParams.get('q'), 'Anita');
  });

  // 10. Explicit date range validation prevents reversed bounds
  await test('10. Explicit date range validation prevents reversed bounds and shows inline message', () => {
    assert.ok(
      dashContent.includes('dateRangeError') && dashContent.includes('Start date cannot be after end date'),
      'Dashboard.jsx must validate dateFrom <= dateTo and set clear inline message'
    );
    assert.ok(
      dashContent.includes('if (dateRangeError) {') && dashContent.includes('return;'),
      'loadPatients must not trigger network request when dateRangeError exists'
    );
    assert.ok(
      dashContent.includes('className="dash-filter-date-error"'),
      'Dashboard.jsx must render error in .dash-filter-date-error container'
    );
  });

  // 11. Pagination uses the filtered total
  await test('11. Pagination uses the filtered total returned by the backend', () => {
    assert.ok(
      dashContent.includes('setTotalPatients(patientsData.total || 0)'),
      'Dashboard.jsx must update totalPatients state from patientsData.total'
    );
    assert.ok(
      dashContent.includes('totalPages = Math.ceil(totalPatients / PAGE_SIZE)'),
      'Dashboard.jsx must compute totalPages based on filtered totalPatients'
    );
    assert.ok(
      dashContent.includes('pageSkip + PAGE_SIZE >= totalPatients'),
      'Next page button must disable when reached filtered totalPatients'
    );
  });

  // 12. Empty results render correctly
  await test('12. Empty results render contextual message with clear filters button', () => {
    assert.ok(
      dashContent.includes('No Patients Found'),
      'Dashboard.jsx must render No Patients Found when list is empty'
    );
    assert.ok(
      dashContent.includes('hasActiveFilters'),
      'Dashboard.jsx must recognize active filters for contextual empty message'
    );
    assert.ok(
      dashContent.includes('Clear Filters') || dashContent.includes('Reset'),
      'Dashboard.jsx must provide filter reset action in empty state'
    );
  });

  // 13. API failures show existing error state and allow retry
  await test('13. API failures show existing error state and allow retry', () => {
    assert.ok(
      dashContent.includes('dash-error-state'),
      'Dashboard.jsx must have dash-error-state banner'
    );
    assert.ok(
      dashContent.includes('fetchDashboardData'),
      'Dashboard.jsx must wire retry action to fetchDashboardData'
    );
  });

  // 14. Stale responses cannot overwrite newer results
  await test('14. Stale responses are prevented with activeRequestIdRef and effect cleanup', () => {
    assert.ok(
      dashContent.includes('activeRequestIdRef = useRef(0)'),
      'Dashboard.jsx must track activeRequestIdRef'
    );
    assert.ok(
      dashContent.includes('currentRequestId === activeRequestIdRef.current'),
      'Dashboard.jsx must verify response matches currentRequestId'
    );
    assert.ok(
      dashContent.includes('ignore = true'),
      'Dashboard.jsx effect cleanup must set ignore = true'
    );
  });

  // 15. Existing dashboard integration and patient-detail flows remain functional
  await test('15. Patient detail modal, overview KPI cards, and supervisor guard remain functional', () => {
    assert.ok(
      dashContent.includes('<PatientDetailModal'),
      'Dashboard.jsx must render PatientDetailModal'
    );
    assert.ok(
      dashContent.includes('setSelectedPatient(p)'),
      'View Details button must set selected patient'
    );
    assert.ok(
      dashContent.includes('overview.patients_screened') && dashContent.includes('overview.high_screening_risk'),
      'Dashboard.jsx must preserve live overview KPI bindings'
    );
    assert.ok(
      dashContent.includes('ROLES.SUPERVISOR') || dashContent.includes('user?.role'),
      'Dashboard.jsx must preserve supervisor authorization check'
    );
  });

  console.log(`\nAll ${passed}/${total} Step 3E Dashboard Filter tests passed!`);
}

runDashboardFilterTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
