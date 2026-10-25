import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const distSwPath = path.join(distDir, 'sw.js');
const manifestPath = path.join(distDir, 'precache-manifest.json');
const assetsDir = path.join(distDir, 'assets');

console.log('--- Starting Service Worker App-Shell Precache Test Suite ---');

// 1. Verify build artifacts exist
assert(fs.existsSync(distDir), 'frontend/dist directory must exist');
assert(fs.existsSync(distSwPath), 'frontend/dist/sw.js must exist');
assert(fs.existsSync(manifestPath), 'frontend/dist/precache-manifest.json must exist');
assert(fs.existsSync(assetsDir), 'frontend/dist/assets must exist');
console.log('✓ [PASS] Production build output artifacts exist');

// 2. Read dist/assets to find generated files
const assetFiles = fs.readdirSync(assetsDir);
const jsAssets = assetFiles.filter(f => f.endsWith('.js') && !f.endsWith('.map'));
const cssAssets = assetFiles.filter(f => f.endsWith('.css') && !f.endsWith('.map'));

assert(jsAssets.length > 0, 'At least one JavaScript bundle asset must be generated');
assert(cssAssets.length > 0, 'At least one CSS bundle asset must be generated');
console.log(`✓ [PASS] Discovered ${jsAssets.length} JS asset(s) and ${cssAssets.length} CSS asset(s) in dist/assets`);

// 3. Inspect dist/sw.js content
const swContent = fs.readFileSync(distSwPath, 'utf-8');

// Ensure no unreplaced build placeholders remain
assert(!swContent.includes('/* __BUILD_ASSETS__ */'), 'dist/sw.js must not contain unreplaced /* __BUILD_ASSETS__ */ placeholder');
console.log('✓ [PASS] dist/sw.js has no unreplaced placeholders');

// Ensure all generated JS and CSS assets are present in PRECACHE_URLS inside dist/sw.js
for (const jsFile of jsAssets) {
  const assetPath = `/assets/${jsFile}`;
  assert(
    swContent.includes(`'${assetPath}'`) || swContent.includes(`"${assetPath}"`),
    `dist/sw.js must include generated JS asset ${assetPath}`
  );
}

for (const cssFile of cssAssets) {
  const assetPath = `/assets/${cssFile}`;
  assert(
    swContent.includes(`'${assetPath}'`) || swContent.includes(`"${assetPath}"`),
    `dist/sw.js must include generated CSS asset ${assetPath}`
  );
}
console.log('✓ [PASS] All generated JS and CSS assets are included in dist/sw.js PRECACHE_URLS');

// 4. Ensure essential app shell files are in PRECACHE_URLS
assert(swContent.includes("'/'") || swContent.includes('"/"'), 'dist/sw.js must cache /');
assert(swContent.includes("'/index.html'") || swContent.includes('"/index.html"'), 'dist/sw.js must cache /index.html');
assert(swContent.includes("'/favicon.svg'") || swContent.includes('"/favicon.svg"'), 'dist/sw.js must cache /favicon.svg');
assert(swContent.includes("'/icons.svg'") || swContent.includes('"/icons.svg"'), 'dist/sw.js must cache /icons.svg');
console.log('✓ [PASS] Base app-shell navigation and icon files are included in PRECACHE_URLS');

// 5. Ensure API and sensitive data are excluded from caching
assert(swContent.includes("url.pathname.startsWith('/api')"), 'dist/sw.js must exclude /api requests from caching');
assert(swContent.includes("url.pathname.startsWith('/auth')"), 'dist/sw.js must exclude /auth requests from caching');
assert(swContent.includes("url.pathname.startsWith('/screenings')"), 'dist/sw.js must exclude /screenings requests from caching');
assert(swContent.includes("url.pathname.startsWith('/patients')"), 'dist/sw.js must exclude /patients requests from caching');
console.log('✓ [PASS] API and sensitive routes are strictly excluded from service worker caching');

// 6. Ensure offline navigation fallback is properly handled
assert(swContent.includes("caches.match('/index.html')"), 'dist/sw.js must fallback to /index.html on navigation failures');
console.log('✓ [PASS] Navigation requests fall back to app shell when offline');

// 7. Verify precache-manifest.json
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
assert(Array.isArray(manifest.precacheUrls), 'manifest.precacheUrls must be an array');
assert(Array.isArray(manifest.generatedAssets), 'manifest.generatedAssets must be an array');
for (const jsFile of jsAssets) {
  assert(manifest.generatedAssets.includes(`/assets/${jsFile}`), `manifest must include /assets/${jsFile}`);
}
for (const cssFile of cssAssets) {
  assert(manifest.generatedAssets.includes(`/assets/${cssFile}`), `manifest must include /assets/${cssFile}`);
}
console.log('✓ [PASS] precache-manifest.json accurately reflects build output');

console.log('\nAll service worker precache tests passed! Passed: 7/7\n');
