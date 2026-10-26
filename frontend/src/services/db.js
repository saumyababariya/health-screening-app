import Dexie from 'dexie';

/**
 * Dedicated, versioned Dexie.js database instance for ASHA Health Screening PWA.
 * Version 1 defines:
 * - pending_screenings: Primary table for resilient offline screening storage.
 *   Indexes:
 *   - id: Unique stable client record ID (primary key)
 *   - patient_id: Internal patient identifier (e.g. 'P-1001')
 *   - queue_status: Queue state ('pending', 'syncing', 'failed', 'synced')
 *   - created_at: ISO creation timestamp
 *   - retry_count: Number of attempted synchronizations
 */
export const db = new Dexie('AshaHealthScreenDB');

db.version(1).stores({
  pending_screenings: 'id, patient_id, queue_status, created_at, retry_count'
});

export default db;
