#!/usr/bin/env node
/**
 * Edge Scorer Asset and Source Synchronizer
 * Canonical sources:
 *   - edge/src/ (JavaScript scorer implementation)
 *   - edge/assets/edge_models.json (exported model asset)
 * Target:
 *   - frontend/src/edge/ (Vite application bundle source)
 *
 * Usage:
 *   node scripts/sync-edge.js          # Synchronizes files (idempotent)
 *   node scripts/sync-edge.js --check  # Verifies parity without modifying files (exits 1 on drift)
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..', '..');

const SYNC_MAPPINGS = [
  {
    name: 'adapter.js',
    src: join(ROOT, 'edge', 'src', 'adapter.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'adapter.js'),
  },
  {
    name: 'errors.js',
    src: join(ROOT, 'edge', 'src', 'errors.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'errors.js'),
  },
  {
    name: 'index.js',
    src: join(ROOT, 'edge', 'src', 'index.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'index.js'),
  },
  {
    name: 'models.js',
    src: join(ROOT, 'edge', 'src', 'models.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'models.js'),
  },
  {
    name: 'pyfmt.js',
    src: join(ROOT, 'edge', 'src', 'pyfmt.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'pyfmt.js'),
  },
  {
    name: 'scorer.js',
    src: join(ROOT, 'edge', 'src', 'scorer.js'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'scorer.js'),
  },
  {
    name: 'edge_models.json',
    src: join(ROOT, 'edge', 'assets', 'edge_models.json'),
    dest: join(ROOT, 'frontend', 'src', 'edge', 'edge_models.json'),
  },
];

const isCheckMode = process.argv.includes('--check');

function run() {
  let mismatches = 0;
  let updated = 0;

  for (const item of SYNC_MAPPINGS) {
    if (!existsSync(item.src)) {
      console.error(`[sync-edge] Error: Canonical source file missing: ${item.src}`);
      process.exit(1);
    }

    const srcBuf = readFileSync(item.src);
    const destExists = existsSync(item.dest);
    const destBuf = destExists ? readFileSync(item.dest) : null;
    const isIdentical = destExists && srcBuf.equals(destBuf);

    if (isCheckMode) {
      if (!destExists) {
        console.error(`[sync-edge] Mismatch: Target missing for ${item.name}`);
        mismatches++;
      } else if (!isIdentical) {
        console.error(`[sync-edge] Mismatch: Target content drifted for ${item.name}`);
        mismatches++;
      }
    } else {
      if (!isIdentical) {
        const destDir = dirname(item.dest);
        if (!existsSync(destDir)) {
          mkdirSync(destDir, { recursive: true });
        }
        writeFileSync(item.dest, srcBuf);
        updated++;
      }
    }
  }

  if (isCheckMode) {
    if (mismatches > 0) {
      console.error(`[sync-edge] Parity check failed: ${mismatches} file(s) out of sync. Run "npm run sync:edge" to resolve.`);
      process.exit(1);
    }
    console.log(`[sync-edge] Parity check passed: all ${SYNC_MAPPINGS.length} edge files match canonical sources.`);
  } else {
    const unchanged = SYNC_MAPPINGS.length - updated;
    if (updated > 0) {
      console.log(`[sync-edge] Updated ${updated} file(s) from canonical edge/ to frontend/src/edge/. (${unchanged} already in sync)`);
    } else {
      console.log(`[sync-edge] All ${SYNC_MAPPINGS.length} files in frontend/src/edge/ are already up to date.`);
    }
  }
}

run();
