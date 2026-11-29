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

// New versions download in the background. The app then shows a Reload
// button; it never reloads by itself, so an update can't interrupt a run.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: () => updateReady(() => updateSW(true)),
})

// Before the first paint, so a dark device never flashes white.
startTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
