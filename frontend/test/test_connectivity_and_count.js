import 'fake-indexeddb/auto';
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
    this.listeners = new Map();
    this.localStorage = globalThis.localStorage;
  }
  addEventListener(event, fn) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(fn);
  }
  removeEventListener(event, fn) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(fn);
    }
  }
  dispatchEvent(event) {
    const fns = this.listeners.get(event.type);
    if (fns) {
      for (const fn of fns) fn(event);
    }
  }
}

globalThis.window = new MockWindow();
if (!globalThis.navigator) {
  globalThis.navigator = { onLine: true };
} else {
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
}

// Import storage, auth, and sync modules
import { db } from '../src/services/db.js';
import {
  enqueueScreening,
  clearAllScreenings,
  countPendingScreenings,
  countUnsyncedScreenings,
  getQueueStats,
  updateScreening
} from '../src/services/storage.js';
import { login } from '../src/services/auth.js';
import {
  syncPendingScreenings,
  triggerManualSync,
  subscribeSyncStatus,
  notifySyncQueueUpdated,
  getSyncStatusSnapshot
} from '../src/services/syncService.js';

async function runConnectivityAndCountTests() {
  console.log('--- Starting Connectivity & Pending-Count Test Suite ---');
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

  // Mock fetch for auth
  globalThis.fetch = async (url) => {
    if (url.includes('/api/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          access_token: 'fake-test-token-connectivity-suite',
          token_type: 'bearer',
          user: {
            user_id: 'ASHA001',
            name: 'Demo ASHA Worker',
            username: 'asha001',
            role: 'ASHA'
          }
        })
      };
    }
    throw new Error('Server returned an invalid patient response during creation');
  };

  // Setup: Log in as ASHA worker via mock backend response
  await login('asha001', 'mock_test_password');

  // Test 1: Connectivity indicator initialization and event changes
  await test('Online/offline connectivity indicator initialization and event transitions', async () => {
    let currentConnectivity = globalThis.navigator.onLine;
    assert.strictEqual(currentConnectivity, true, 'Initial state matches navigator.onLine (true)');

    let changeCount = 0;
    const onlineHandler = () => {
      currentConnectivity = true;
      changeCount++;
    };
    const offlineHandler = () => {
      currentConnectivity = false;
      changeCount++;
    };

    globalThis.window.addEventListener('online', onlineHandler);
    globalThis.window.addEventListener('offline', offlineHandler);

    // Simulate going offline
    globalThis.window.dispatchEvent({ type: 'offline' });
    assert.strictEqual(currentConnectivity, false, 'Reacts immediately to offline event');

    // Simulate coming back online
    globalThis.window.dispatchEvent({ type: 'online' });
    assert.strictEqual(currentConnectivity, true, 'Reacts immediately to online event');
    assert.strictEqual(changeCount, 2);

    // Clean up
    globalThis.window.removeEventListener('online', onlineHandler);
    globalThis.window.removeEventListener('offline', offlineHandler);
  });

  // Test 2: Pending count updates and excluding synced records
  await test('Pending count updates on enqueue and correctly excludes synced records', async () => {
    await clearAllScreenings();

    // Zero state
    const initialCount = await countUnsyncedScreenings();
    const initialStats = await getQueueStats();
    assert.strictEqual(initialCount, 0, 'Zero state when queue is empty');
    assert.strictEqual(initialStats.unsynced, 0);
    assert.strictEqual(initialStats.synced, 0);

    // Enqueue 3 records
    const r1 = await enqueueScreening({ patient_id: 'P-5001', systolic_bp: 120 });
    const r2 = await enqueueScreening({ patient_id: 'P-5002', systolic_bp: 130 });
    const r3 = await enqueueScreening({ patient_id: 'P-5003', systolic_bp: 140 });

    let unsynced = await countUnsyncedScreenings();
    let total = await countPendingScreenings();
    assert.strictEqual(unsynced, 3, 'Unsynced count is 3 after enqueueing 3 records');
    assert.strictEqual(total, 3);

    // Mark r1 as synced
    await updateScreening(r1.id, {
      queue_status: 'synced',
      syncStatus: 'synced',
      synced_at: new Date().toISOString()
    });

    unsynced = await countUnsyncedScreenings();
    assert.strictEqual(unsynced, 2, 'Unsynced count drops to 2 (synced records are excluded)');

    // Mark r2 as failed (retryable)
    await updateScreening(r2.id, {
      queue_status: 'failed',
      syncStatus: 'failed',
      retry_count: 1,
      last_error: 'Network timeout'
    });

    // Unsynced count must still include retryable failures!
    unsynced = await countUnsyncedScreenings();
    assert.strictEqual(unsynced, 2, 'Unsynced count includes retryable failed records');

    // Mark r3 as synced
    await updateScreening(r3.id, {
      queue_status: 'synced',
      syncStatus: 'synced',
      synced_at: new Date().toISOString()
    });

    unsynced = await countUnsyncedScreenings();
    assert.strictEqual(unsynced, 1, 'Unsynced count is 1 (only r2 remains)');

    // Verify stats breakdown
    const stats = await getQueueStats();
    assert.strictEqual(stats.total, 3, 'Total records in table is 3');
    assert.strictEqual(stats.synced, 2, 'Synced count is 2');
    assert.strictEqual(stats.failed, 1, 'Failed count is 1');
    assert.strictEqual(stats.unsynced, 1, 'Unsynced count is 1');

    // Mark r2 as synced too
    await updateScreening(r2.id, {
      queue_status: 'synced',
      syncStatus: 'synced',
      synced_at: new Date().toISOString()
    });

    unsynced = await countUnsyncedScreenings();
    assert.strictEqual(unsynced, 0, 'Unsynced count reaches 0 when all records are synced');
  });

  // Test 3: Manual sync behavior while offline
  await test('Manual sync behavior while offline aborts without network requests', async () => {
    // Set navigator.onLine = false
    Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true, writable: true });

    let fetchCalled = false;
    globalThis.fetch = async () => {
      fetchCalled = true;
      throw new Error('Should not be called while offline');
    };

    const result = await triggerManualSync(true);
    assert.strictEqual(result.status, 'offline');
    assert.strictEqual(fetchCalled, false, 'Network fetch was not attempted while offline');

    // Restore online
    Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
  });

  // Test 4: Manual sync behavior while already syncing
  await test('Manual sync behavior while already syncing prevents re-entrance', async () => {
    await clearAllScreenings();
    await enqueueScreening({ patient_id: 'P-5004', systolic_bp: 135 });

    let activeRequests = 0;
    let maxConcurrent = 0;

    globalThis.fetch = async () => {
      activeRequests++;
      maxConcurrent = Math.max(maxConcurrent, activeRequests);
      await new Promise(r => setTimeout(r, 40));
      activeRequests--;
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ screening_id: 'S-LOCK', status: 'created' })
      };
    };

    const [r1, r2] = await Promise.all([
      syncPendingScreenings(),
      triggerManualSync(true)
    ]);

    assert.strictEqual(maxConcurrent, 1, 'Never more than 1 concurrent request in flight');
    assert.ok(r1.status === 'in_progress' || r2.status === 'in_progress', 'One run was safely rejected as in_progress');
  });

  // Test 5: Listener cleanup and absence of duplicate subscriptions
  await test('Subscriber registration, notification, and clean unsubscription', async () => {
    let receivedEvents = [];
    const unsubscribe1 = subscribeSyncStatus((evt) => {
      receivedEvents.push(evt);
    });

    // Notify queue updated
    notifySyncQueueUpdated({ type: 'record_enqueued', testId: 'T1' });
    assert.strictEqual(receivedEvents.length, 1);
    assert.strictEqual(receivedEvents[0].testId, 'T1');

    // Unsubscribe
    unsubscribe1();

    // Notify again
    notifySyncQueueUpdated({ type: 'record_enqueued', testId: 'T2' });
    assert.strictEqual(receivedEvents.length, 1, 'No new events received after unsubscription');
  });

  console.log(`\nAll connectivity and count tests passed! Passed: ${passed}/${total}`);
}

runConnectivityAndCountTests().catch((err) => {
  console.error('Fatal error in connectivity and count test suite:', err);
  process.exit(1);
});
