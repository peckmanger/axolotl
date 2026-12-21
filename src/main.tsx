import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startTheme } from './lib/theme'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/inter/latin-800.css'
import '@fontsource/inter-tight/latin-800.css'
import '@fontsource/inter-tight/latin-900.css'
import './styles/app.css'
import { App } from './App'
import { updateReady } from './lib/update'

// The app holds your folder permission, so it never runs inside someone
// else's page (clickjacking). A real header would do this, but GitHub Pages
// can't send one, and frame-ancestors is ignored in a <meta> policy.
if (window.top !== window.self) {
  document.body.textContent = 'Axolotl only runs in its own window.'
  throw new Error('Axolotl refuses to run inside a frame')
}

// Until V2.12.1 the service worker (scope /axolotl/) answered every
// navigation with the app's own shell, the public demo under /axolotl/demo/
// included, so the demo showed the sign-in screen. The new worker leaves
// /demo/ alone, but a browser still holding the old one would keep doing it
// until the person accepts an update they cannot see. So when the app finds
// itself running at a demo address, it clears the worker and loads the page
// again, once: the second load comes from the network and is the demo.
const demoPath = `${import.meta.env.BASE_URL}demo/`
const strayed = !import.meta.env.VITE_DEMO_SITE && location.pathname.startsWith(demoPath) && !!navigator.serviceWorker?.controller
if (strayed) {
  void navigator.serviceWorker.getRegistrations().then(async (regs) => {
    await Promise.all(regs.map((r) => r.unregister()))
    location.reload()
  })
}

// V2.13.2: the worker can now change while the page is open (skipWaiting).
// If that happens at a demo address, this page came from the old worker and
// is the app's shell rather than the demo, so load it again: the new worker
// leaves /demo/ alone and the second load is the real demo. Once only.
if (!strayed && !import.meta.env.VITE_DEMO_SITE) {
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    if ((e.data as { type?: string } | null)?.type !== 'axolotl:worker-changed') return
    if (!location.pathname.startsWith(demoPath)) return
    if (sessionStorage.getItem('axolotl:demo-reloaded')) return
    sessionStorage.setItem('axolotl:demo-reloaded', '1')
    location.reload()
  })
}

// New versions download in the background. The app then shows a Reload
// button; it never reloads by itself, so an update can't interrupt a run.
if (!strayed) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh: () => updateReady(() => updateSW(true)),
  })
}

// Before the first paint, so a dark device never flashes white.
startTheme()

if (!strayed)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
