import assert from 'node:assert';

// Mock localStorage on globalThis for Node.js test environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

// Event target mock for window
class MockWindow {
  constructor() {
    this.localStorage = globalThis.localStorage;
  }
}
if (!globalThis.navigator) {
  globalThis.navigator = { onLine: true };
} else {
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
}

import {
  login,
  logout,
  getCurrentUser,
  getAuthToken,
  setAuthToken,
  isAuthenticated,
  ROLES
} from '../src/services/auth.js';

async function runAuthServiceTests() {
  console.log('--- Starting Auth Service Test Suite ---');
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

  // Test 1: Successful online login saves token and user in session
  await test('Online login with valid credentials persists session and bearer token', async () => {
    localStorage.clear();

    let capturedUrl = null;
    let capturedOptions = null;

    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          access_token: 'valid-test-access-token-999',
          token_type: 'bearer',
          user: {
            user_id: 'ASHA001',
            name: 'Demo ASHA Worker',
            username: 'asha001',
            role: ROLES.ASHA
          }
        })
      };
    };

    const res = await login('asha001', 'realpassword123');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.user.userId, 'ASHA001');
    assert.strictEqual(res.user.role, 'ASHA');
    assert.strictEqual(res.user.token, 'valid-test-access-token-999');

    // Verify fetch details
    assert.ok(capturedUrl.endsWith('/api/auth/login'), 'Requested /api/auth/login');
    assert.strictEqual(capturedOptions.method, 'POST');
    const body = JSON.parse(capturedOptions.body);
    assert.strictEqual(body.username, 'asha001');
    assert.strictEqual(body.password, 'realpassword123');

    // Verify localStorage persistence
    assert.strictEqual(isAuthenticated(), true, 'isAuthenticated is true after login');
    assert.strictEqual(getAuthToken(), 'valid-test-access-token-999', 'Token retrieved via getAuthToken()');
    const currentUser = getCurrentUser();
    assert.strictEqual(currentUser.username, 'asha001');
    assert.strictEqual(currentUser.role, 'ASHA');
  });

  // Test 2: Invalid credentials (HTTP 401) does not authenticate or store session
  await test('Invalid credentials (HTTP 401) fails cleanly without storing tokens', async () => {
    localStorage.clear();

    globalThis.fetch = async () => {
      return {
        ok: false,
        status: 401,
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'Invalid username or password' })
      };
    };

    const res = await login('asha001', 'wrongpassword');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.status, 401);
    assert.strictEqual(res.message, 'Invalid username or password');

    // Verify no session stored
    assert.strictEqual(isAuthenticated(), false, 'isAuthenticated remains false');
    assert.strictEqual(getAuthToken(), null, 'getAuthToken returns null');
    assert.strictEqual(getCurrentUser(), null, 'getCurrentUser returns null');
  });

  // Test 3: Inactive user account (HTTP 403)
  await test('Inactive account (HTTP 403) returns specific user message', async () => {
    localStorage.clear();

    globalThis.fetch = async () => {
      return {
        ok: false,
        status: 403,
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'User is inactive' })
      };
    };

    const res = await login('inactive_user', 'any_password');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.status, 403);
    assert.ok(res.message.includes('inactive'), 'Reports inactive account message');
    assert.strictEqual(isAuthenticated(), false);
  });

  // Test 4: Network failure when logging in without session
  await test('Network failure during login returns network error without fabricating tokens', async () => {
    localStorage.clear();

    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    const res = await login('asha001', 'password');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.isNetworkError, true);
    assert.ok(res.message.includes('network connection'), 'Provides network error advice');

    // Verify no fabricated token was generated
    assert.strictEqual(isAuthenticated(), false, 'Never authenticate offline without prior session');
    assert.strictEqual(getAuthToken(), null);
    assert.strictEqual(getCurrentUser(), null);
  });

  // Test 5: Offline access with cached session
  await test('Cached session remains valid for offline operations', async () => {
    localStorage.clear();

    // Seed a valid authenticated session from prior online login
    const cachedUser = {
      userId: 'ASHA001',
      name: 'Demo ASHA Worker',
      username: 'asha001',
      role: 'ASHA',
      token: 'cached-server-jwt-12345',
      loggedInAt: new Date().toISOString()
    };
    localStorage.setItem('health_screening_auth', JSON.stringify(cachedUser));
    localStorage.setItem('health_screening_auth_token', cachedUser.token);

    // Simulate going offline
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true, writable: true });

    // Verify cached session functions without network
    assert.strictEqual(isAuthenticated(), true, 'Cached session is authenticated offline');
    assert.strictEqual(getAuthToken(), 'cached-server-jwt-12345', 'Token retrieved offline');
    const user = getCurrentUser();
    assert.strictEqual(user.userId, 'ASHA001');
    assert.strictEqual(user.role, 'ASHA');

    // Restore online
    Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
  });

  // Test 6: Logout cleanly removes session and token
  await test('Logout clears all session and token storage', async () => {
    assert.strictEqual(isAuthenticated(), true);

    const result = logout();
    assert.strictEqual(result, true);

    assert.strictEqual(isAuthenticated(), false);
    assert.strictEqual(getAuthToken(), null);
    assert.strictEqual(getCurrentUser(), null);
    assert.strictEqual(localStorage.getItem('health_screening_auth'), null);
    assert.strictEqual(localStorage.getItem('health_screening_auth_token'), null);
  });

  console.log(`\nAll Auth Service tests passed! Passed: ${passed}/${total}`);
}

runAuthServiceTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
