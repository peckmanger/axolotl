import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { contentSecurityPolicy } from './src/lib/csp'

/** Puts the Content Security Policy into the built index.html (GitHub Pages can't send it as a header). */
function csp(): Plugin {
  let supabaseUrl: string | undefined
  return {
    name: 'axolotl-csp',
    apply: 'build',
    configResolved(config) {
      const env = { ...loadEnv(config.mode, process.cwd(), 'VITE_'), ...process.env }
      supabaseUrl = env.VITE_DEMO === '1' ? undefined : env.VITE_SUPABASE_URL
    },
    transformIndexHtml: {
      order: 'post',
      handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(supabaseUrl) }, injectTo: 'head-prepend' }],
    },
  }
}

/**
 * What pdf.js fetches while it reads a PDF (V2.31.0): the fonts a PDF may
 * leave out, the character maps of East Asian ones, and the decoders for
 * scanned pages. The decoders are the plain-JavaScript ones, because the
 * policy above does not let WebAssembly run. Served from the app itself, so
 * opening a paper asks nobody else for anything.
 */
function pdfjsFiles(): Plugin {
  const root = join(import.meta.dirname, 'node_modules/pdfjs-dist')
  const files = ['standard_fonts', 'cmaps', 'wasm'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((f) => dir !== 'wasm' || f.endsWith('_nowasm_fallback.js') || f.startsWith('LICENSE'))
      .map((f) => `${dir}/${f}`),
  )
  return {
    name: 'axolotl-pdfjs-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const at = (req.url ?? '').split('?')[0].split('/pdfjs/')[1]
        if (!at || !files.includes(at)) return next()
        if (at.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
        res.end(readFileSync(join(root, at)))
      })
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(root, f)) })
    },
  }
}

// Where the app is served from: '/' locally, '/axolotl/' on GitHub Pages
// (https://<you>.github.io/axolotl/). The deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH ?? '/'

// The public demo (V2.7.0) is a second copy under /demo/. It installs no
// service worker: one app per origin is enough, and two scopes on GitHub
// Pages would fight over the same cache.
const demoSite = process.env.VITE_DEMO_SITE === '1'

// Shown on the sign-in and settings screens, so you can tell which version is running.
// The release (V2.0.1, …) comes from package.json and leads, as it is what a bug report names.
// `version` is what npm needs and must stay plain numbers; `release` is what
// the app shows, for a line of releases numbered another way (V2.M1.0, the
// Mouse House). Without one, the version is shown as it stands.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string; release?: string }
const release = pkg.release ?? `V${pkg.version}`
const build = `${release} · ${(process.env.GITHUB_SHA ?? 'local').slice(0, 7)} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`

export default defineConfig({
  base,
  define: { 'import.meta.env.VITE_BUILD': JSON.stringify(build) },
  plugins: [
    react(),
    csp(),
    pdfjsFiles(),
    VitePWA({
      disable: demoSite,
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Axolotl',
        short_name: 'Axolotl',
        description: 'Protocols, runs and lab book for the bench.',
        theme_color: '#0B0B0B',
        background_color: '#FFFFFF',
        display: 'standalone',
        id: base,
        start_url: base,
        // Without the trailing slash: the router's home URL is /axolotl, and
        // anything outside the scope makes Chrome show its address bar.
        scope: base.replace(/\/$/, '') || '/',
        // Windows opens a notification or a taskbar shortcut in the window
        // that is already open instead of starting a second one.
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        // Right-click the icon in the Windows taskbar or the Mac dock.
        shortcuts: [
          { name: 'Today', url: base, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Calendar & to-dos', short_name: 'Calendar', url: `${base}plan`, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Cultures', url: `${base}cultures`, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Calculators', url: `${base}calc`, icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
        ],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // The service worker precaches the app's own built files and nothing
      // else. There is deliberately no runtimeCaching: answers from Supabase
      // (your data, your session) never go into the service worker cache.
      // Offline data lives in IndexedDB, under the app's own control.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The default of 2 MB silently leaves a bigger file out, and without the
        // app's own script nothing would open offline.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // A new worker normally waits until every Axolotl page is closed, and
        // phones and pinned tabs are never closed, so the V2.12.1 fix below
        // could sit unused for days while the old worker kept answering the
        // demo with the app's shell. These two let the new worker take over as
        // soon as it has downloaded (V2.13.2).
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: `${base}index.html`,
        // …but never for the public demo under /demo/. It is a second app on
        // the same origin, and without this the installed service worker
        // answered every demo URL with the main app's shell, so the demo
        // showed the sign-in screen (V2.12.1).
        navigateFallbackDenylist: [new RegExp(`^${base}demo/`)],
        // Push and notification-click handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        // pdf.js ships its worker as .mjs. Named .js, it is cached for offline
        // reading like every other script, and no host serves it as the wrong type.
        assetFileNames: (a) => (a.names[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  test: {
    globals: true,
    // Each test file gets its own jsdom, and a dozen of those at once starve
    // the UI tests of the time their waits allow, which made two of them fail
    // about one run in three. The database tests run a real Postgres in the
    // same process, so one worker per core leaves the UI tests nothing; one
    // fewer is barely slower and does not starve them.
    maxWorkers: 3,
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 20000,
  },
})
