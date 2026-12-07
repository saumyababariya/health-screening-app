/**
 * Reactive Hook for Connectivity and Sync Queue State.
 * 
 * Provides:
 * - Reactive browser online/offline status (via navigator.onLine & window events).
 * - Live count of unsynced screening submissions from IndexedDB.
 * - Queue breakdown (pending, failed, synced, validation errors, auth errors).
 * - Sync state (idle, syncing, offline, all_synced, attention_needed).
 * - Race-condition protected state updates.
 * - Clean listener teardown on unmount.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { countUnsyncedScreenings, getQueueStats } from '../services/storage.js';
import {
  subscribeSyncStatus,
  triggerManualSync,
  getSyncStatusSnapshot
} from '../services/syncService.js';

export function useSyncQueue() {
  const [isOnline, setIsOnline] = useState(() => {
    return typeof navigator !== 'undefined' && 'onLine' in navigator
      ? navigator.onLine
      : true;
  });

  const [isSyncing, setIsSyncing] = useState(() => {
    return getSyncStatusSnapshot().isSyncRunning;
  });

  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [queueStats, setQueueStats] = useState({
    total: 0,
    unsynced: 0,
    pending: 0,
    syncing: 0,
    failed: 0,
    synced: 0,
    validationError: 0,
    authError: 0,
    identityUnresolved: 0,
    blockedIdentity: 0,
    resolvableIdentity: 0,
    actionableCount: 0,
    validationErrors: []
  });

  const [lastSyncResult, setLastSyncResult] = useState(null);
  const [lastSyncTime, setLastSyncTime] = useState(null);

  // Sequence ref to prevent out-of-order stale async resolutions
  const updateSequenceRef = useRef(0);
  const isMountedRef = useRef(true);

  const refreshCounts = useCallback(async () => {
    const seq = ++updateSequenceRef.current;
    try {
      const [count, stats] = await Promise.all([
        countUnsyncedScreenings(),
        getQueueStats()
      ]);

      if (isMountedRef.current && seq === updateSequenceRef.current) {
        setUnsyncedCount(count);
        setQueueStats(stats);
      }
    } catch (err) {
      console.warn('[useSyncQueue] Failed to refresh queue counts:', err);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    // 1. Initial count retrieval (deferred to microtask to avoid synchronous render cascade)
    void Promise.resolve().then(() => {
      if (isMountedRef.current) {
        refreshCounts();
      }
    });

    // 2. Browser connectivity listeners
    const handleOnline = () => {
      if (isMountedRef.current) {
        setIsOnline(true);
        refreshCounts();
      }
    };

    const handleOffline = () => {
      if (isMountedRef.current) {
        setIsOnline(false);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // 3. Subscribe to syncService lifecycle events
    const unsubscribeSync = subscribeSyncStatus((event) => {
      if (!isMountedRef.current) return;

      if (event.type === 'sync_start') {
        setIsSyncing(true);
      } else if (event.type === 'sync_complete') {
        setIsSyncing(false);
        setLastSyncResult(event.summary || null);
        setLastSyncTime(new Date().toISOString());
        refreshCounts();
      } else if (
        event.type === 'record_synced' ||
        event.type === 'record_failed' ||
        event.type === 'record_enqueued' ||
        event.type === 'queue_updated'
      ) {
        refreshCounts();
      }
    });

    return () => {
      isMountedRef.current = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribeSync();
    };
  }, [refreshCounts]);

  const handleManualSync = useCallback(async (forceRetry = true) => {
    if (!isOnline || isSyncing) {
      return {
        status: !isOnline ? 'offline' : 'in_progress',
        message: !isOnline ? 'Cannot sync while offline' : 'Sync already in progress'
      };
    }
    const result = await triggerManualSync(forceRetry);
    await refreshCounts();
    return result;
  }, [isOnline, isSyncing, refreshCounts]);

  // Derived connectivity label and sync state
  let overallStatus;
  if (!isOnline) {
    overallStatus = 'offline';
  } else if (isSyncing) {
    overallStatus = 'syncing';
  } else if (unsyncedCount > 0) {
    if (queueStats.authError > 0 || queueStats.validationError > 0 || queueStats.blockedIdentity > 0) {
      overallStatus = 'attention_needed';
    } else {
      overallStatus = 'pending';
    }
  } else {
    overallStatus = 'all_synced';
  }

  return {
    isOnline,
    isSyncing,
    unsyncedCount,
    actionableCount: queueStats.actionableCount ?? unsyncedCount,
    queueStats,
    overallStatus,
    lastSyncResult,
    lastSyncTime,
    refreshCounts,
    triggerSync: handleManualSync
  };
}

export default useSyncQueue;
