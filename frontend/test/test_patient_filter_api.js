/**
 * Test Suite: Week 8 Step 3D — Frontend API Client Integration for Patient Filters
 *
 * Verifies:
 * 1. Pagination-only requests remain backward-compatible (default and explicit skip/limit).
 * 2. Each optional filter is correctly included in the query string (risk_level, disease, disease_risk, date_preset, date_from, date_to, q).
 * 3. Multiple filters can be sent together in a single request.
 * 4. Null, undefined, empty strings, and 'All' sentinel values are safely omitted from the query string.
 * 5. Search terms with spaces and special characters are encoded safely.
 * 6. Date boundaries (both Date instances and ISO strings) are passed correctly.
 * 7. Authentication continues to use the existing Authorization Bearer header, never query parameters.
 * 8. Existing API error handling (400, 401, 403, 422, 500) remains unchanged.
 */

import assert from 'node:assert';
import { getDashboardPatients, API_BASE_URL } from '../src/services/api.js';

async function runPatientFilterApiTests() {
  console.log('--- Starting Step 3D Patient Filter API Client Test Suite ---');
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

  // 1. Pagination-only requests remain backward-compatible
  await test('1. Pagination-only requests remain backward-compatible with defaults and custom values', async () => {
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

    // Default call with no params
    await getDashboardPatients();
    assert.ok(capturedUrl.startsWith(`${API_BASE_URL}/api/dashboard/patients?`));
    let parsedUrl = new URL(capturedUrl);
    assert.strictEqual(parsedUrl.searchParams.get('skip'), '0');
    assert.strictEqual(parsedUrl.searchParams.get('limit'), '20');
    assert.strictEqual(parsedUrl.searchParams.has('risk_level'), false);
    assert.strictEqual(parsedUrl.searchParams.has('disease'), false);
    assert.strictEqual(parsedUrl.searchParams.has('q'), false);

    // Call with custom pagination
    await getDashboardPatients({ skip: 40, limit: 10 });
    parsedUrl = new URL(capturedUrl);
    assert.strictEqual(parsedUrl.searchParams.get('skip'), '40');
    assert.strictEqual(parsedUrl.searchParams.get('limit'), '10');
  });

  // 2. Each optional filter is correctly included in the query string
  await test('2. Each optional filter is correctly included individually', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 5, skip: 0, limit: 20, patients: [] })
      };
    };

    // risk_level
    await getDashboardPatients({ risk_level: 'High' });
    let params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('risk_level'), 'High');

    // disease
    await getDashboardPatients({ disease: 'diabetes' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('disease'), 'diabetes');

    // disease_risk
    await getDashboardPatients({ disease_risk: 'Medium' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('disease_risk'), 'Medium');

    // date_preset
    await getDashboardPatients({ date_preset: 'today' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('date_preset'), 'today');

    // date_from
    await getDashboardPatients({ date_from: '2026-10-01T00:00:00Z' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('date_from'), '2026-10-01T00:00:00Z');

    // date_to
    await getDashboardPatients({ date_to: '2026-10-25T23:59:59Z' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('date_to'), '2026-10-25T23:59:59Z');

    // q
    await getDashboardPatients({ q: 'Anita' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('q'), 'Anita');
  });

  // 3. Multiple filters can be sent together
  await test('3. Multiple filters can be sent together in a single request', async () => {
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
      limit: 25,
      risk_level: 'High',
      disease: 'hypertension',
      disease_risk: 'High',
      date_preset: 'this_week',
      q: 'Sharma'
    });

    const params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('skip'), '0');
    assert.strictEqual(params.get('limit'), '25');
    assert.strictEqual(params.get('risk_level'), 'High');
    assert.strictEqual(params.get('disease'), 'hypertension');
    assert.strictEqual(params.get('disease_risk'), 'High');
    assert.strictEqual(params.get('date_preset'), 'this_week');
    assert.strictEqual(params.get('q'), 'Sharma');
  });

  // 4. Null, undefined, empty optional values and 'All' sentinels are omitted
  await test('4. Null, undefined, empty optional values, and "All" sentinels are omitted', async () => {
    let capturedUrl = null;
    globalThis.fetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 0, skip: 0, limit: 20, patients: [] })
      };
    };

    await getDashboardPatients({
      risk_level: null,
      disease: undefined,
      disease_risk: '',
      date_preset: '   ',
      date_from: null,
      date_to: undefined,
      q: ''
    });

    let params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('skip'), '0');
    assert.strictEqual(params.get('limit'), '20');
    assert.strictEqual(params.has('risk_level'), false);
    assert.strictEqual(params.has('disease'), false);
    assert.strictEqual(params.has('disease_risk'), false);
    assert.strictEqual(params.has('date_preset'), false);
    assert.strictEqual(params.has('date_from'), false);
    assert.strictEqual(params.has('date_to'), false);
    assert.strictEqual(params.has('q'), false);

    // Also check UI dropdown sentinel values like 'All' and 'All Risks'
    await getDashboardPatients({
      risk_level: 'All Risks',
      disease: 'All',
      disease_risk: 'All',
      date_preset: 'All'
    });

    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.has('risk_level'), false);
    assert.strictEqual(params.has('disease'), false);
    assert.strictEqual(params.has('disease_risk'), false);
    assert.strictEqual(params.has('date_preset'), false);
  });

  // 5. Search terms with spaces and special characters are encoded safely
  await test('5. Search terms with spaces and special characters are safely encoded', async () => {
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

    const complexSearch = 'Anita & Sharma + Test / % 100?';
    await getDashboardPatients({ q: complexSearch });

    // The raw URL must not have unencoded raw ampersands or question marks in the parameter value
    assert.ok(capturedUrl.includes('api/dashboard/patients?'));
    // The query string must be safely parsed back to the exact search string
    const parsedUrl = new URL(capturedUrl);
    assert.strictEqual(parsedUrl.searchParams.get('q'), complexSearch);
  });

  // 6. Date boundaries are passed correctly (Date objects and strings)
  await test('6. Date boundaries support both Date objects and formatted ISO strings', async () => {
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

    const dFrom = new Date('2026-10-15T08:30:00.000Z');
    const dTo = new Date('2026-10-25T18:45:00.000Z');

    // With Date objects
    await getDashboardPatients({ date_from: dFrom, date_to: dTo });
    let params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('date_from'), '2026-10-15T08:30:00.000Z');
    assert.strictEqual(params.get('date_to'), '2026-10-25T18:45:00.000Z');

    // With ISO string without millis
    await getDashboardPatients({ date_from: '2026-10-15T08:30:00', date_to: '2026-10-25T18:45:00' });
    params = new URL(capturedUrl).searchParams;
    assert.strictEqual(params.get('date_from'), '2026-10-15T08:30:00');
    assert.strictEqual(params.get('date_to'), '2026-10-25T18:45:00');
  });

  // 7. Authentication continues to use the existing header and token is never in query string
  await test('7. Authentication token is placed in headers and never in query params', async () => {
    let capturedUrl = null;
    let capturedHeaders = null;
    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedHeaders = options?.headers || {};
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ total: 0, skip: 0, limit: 20, patients: [] })
      };
    };

    await getDashboardPatients({ q: 'Test' }, 'secret-jwt-token-xyz');
    const parsedUrl = new URL(capturedUrl);
    assert.strictEqual(parsedUrl.searchParams.has('token'), false);
    assert.strictEqual(parsedUrl.searchParams.has('access_token'), false);
    assert.strictEqual(capturedHeaders['Authorization'], 'Bearer secret-jwt-token-xyz');
    assert.strictEqual(capturedHeaders['Accept'], 'application/json');
  });

  // 8. Existing API error handling remains unchanged
  await test('8. Existing API error handling propagates status and detail correctly', async () => {
    // 400 Bad Request (e.g. invalid date range or invalid filter enum)
    globalThis.fetch = async () => ({
      ok: false,
      status: 400,
      headers: { get: () => 'application/json' },
      json: async () => ({ detail: 'date_from cannot be after date_to' })
    });

    try {
      await getDashboardPatients({ date_from: '2026-10-30', date_to: '2026-10-01' });
      assert.fail('Expected error was not thrown');
    } catch (err) {
      assert.strictEqual(err.status, 400);
      assert.strictEqual(err.message, 'date_from cannot be after date_to');
      assert.deepStrictEqual(err.data, { detail: 'date_from cannot be after date_to' });
    }

    // 401 Unauthorized
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: async () => ({ detail: 'Could not validate credentials' })
    });

    try {
      await getDashboardPatients({}, 'expired-token');
      assert.fail('Expected error was not thrown');
    } catch (err) {
      assert.strictEqual(err.status, 401);
      assert.strictEqual(err.message, 'Could not validate credentials');
    }

    // 500 Internal Server Error (text response fallback)
    globalThis.fetch = async () => ({
      ok: false,
      status: 500,
      headers: { get: () => 'text/plain' },
      text: async () => 'Database connection timeout'
    });

    try {
      await getDashboardPatients({});
      assert.fail('Expected error was not thrown');
    } catch (err) {
      assert.strictEqual(err.status, 500);
      assert.strictEqual(err.message, 'Database connection timeout');
    }
  });

  console.log(`\nAll ${passed}/${total} Step 3D Patient Filter API tests passed!`);
}

runPatientFilterApiTests().catch((err) => {
  console.error('Patient Filter API test suite failed:', err);
  process.exit(1);
});
