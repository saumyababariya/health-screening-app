import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Custom Vite plugin to inject build-generated JS & CSS bundle assets
 * into dist/sw.js PRECACHE_URLS array dynamically, without hardcoding hashed filenames.
 */
function pwaAppShellPlugin() {
  let generatedAssets = []

  return {
    name: 'pwa-app-shell',
    apply: 'build',
    generateBundle(options, bundle) {
      // Collect all emitted JS and CSS files from the bundle
      generatedAssets = Object.keys(bundle)
        .filter(fileName =>
          (fileName.endsWith('.js') || fileName.endsWith('.css')) &&
          !fileName.endsWith('.map')
        )
        .map(fileName => `/${fileName.replace(/\\/g, '/')}`)
        .sort()
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist')
      const distSwPath = path.join(distDir, 'sw.js')

      if (!fs.existsSync(distSwPath)) {
        console.warn('[pwa-app-shell] dist/sw.js not found, skipping precache injection.')
        return
      }

      // Also scan dist/assets on disk as a safeguard
      const assetsDir = path.join(distDir, 'assets')
      if (fs.existsSync(assetsDir)) {
        const filesOnDisk = fs.readdirSync(assetsDir)
        for (const file of filesOnDisk) {
          if ((file.endsWith('.js') || file.endsWith('.css')) && !file.endsWith('.map')) {
            const assetPath = `/assets/${file}`
            if (!generatedAssets.includes(assetPath)) {
              generatedAssets.push(assetPath)
            }
          }
        }
      }
      generatedAssets.sort()

      console.log(`[pwa-app-shell] Injecting ${generatedAssets.length} build asset(s) into dist/sw.js:`, generatedAssets)

      let swContent = fs.readFileSync(distSwPath, 'utf-8')

      const basePrecache = [
        '/',
        '/index.html',
        '/favicon.svg',
        '/icons.svg'
      ]

      const combinedPrecache = Array.from(new Set([...basePrecache, ...generatedAssets]))
      const formattedArray = `const PRECACHE_URLS = [\n${combinedPrecache.map(url => `  '${url}'`).join(',\n')}\n];`

      if (swContent.includes('/* __BUILD_ASSETS__ */')) {
        const assetsFormatted = generatedAssets.map(url => `  '${url}'`).join(',\n')
        swContent = swContent.replace(/\/\* __BUILD_ASSETS__ \*\//, assetsFormatted)
      } else {
        swContent = swContent.replace(/const PRECACHE_URLS = \[[^\]]*\];/, formattedArray)
      }

      fs.writeFileSync(distSwPath, swContent, 'utf-8')

      // Also write an asset manifest for easy inspection and test validation
      const manifestPath = path.join(distDir, 'precache-manifest.json')
      fs.writeFileSync(
        manifestPath,
        JSON.stringify({ precacheUrls: combinedPrecache, generatedAssets }, null, 2),
        'utf-8'
      )
      console.log('[pwa-app-shell] Successfully injected precache URLs into dist/sw.js and wrote precache-manifest.json')
    }
  }
}

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: true,
    port: 5173
  },
  preview: {
    host: true,
    port: 4173
  },
  plugins: [
    react(),
    pwaAppShellPlugin()
  ],
})

