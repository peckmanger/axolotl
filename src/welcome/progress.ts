import { useEffect, useState, useSyncExternalStore } from 'react'

// Where somebody is in the guided sign-up (V2.33.0), kept in this browser so
// that a reload, or the installed app opening in its own window, carries on
// from the same step.

/** The seven steps, by number. The first four can be done without an account. */
export const STEP = { welcome: 0, staySignedIn: 1, install: 2, open: 3, account: 4, secondFactor: 5, you: 6 } as const
export const STEPS = 7

export interface Progress {
  step: number
  /** The code from the invitation link, until it is used. */
  code?: string
}

const KEY = 'axolotl:welcome'

export function readProgress(): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Progress | null
    return p && Number.isInteger(p.step) && p.step >= 0 && p.step < STEPS ? p : null
  } catch {
    return null
  }
}

export function writeProgress(p: Progress | null) {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage blocked: the steps still work, they just start over on a reload.
  }
}

/** Running as an installed app, in its own window. */
const standalone = () => (navigator as unknown as { standalone?: boolean }).standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches

/** Follows along: Chrome moves the page into the app's own window when it is installed. */
export function useOwnWindow(): boolean {
  const [own, setOwn] = useState(standalone)
  useEffect(() => {
    const q = window.matchMedia?.('(display-mode: standalone)')
    const on = () => setOwn(standalone())
    q?.addEventListener?.('change', on)
    return () => q?.removeEventListener?.('change', on)
  }, [])
  return own
}

// Chrome and Edge offer to install once, early, and only to whoever is
// listening. The offer is kept here for the Install button to use.
interface InstallOffer extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let offer: InstallOffer | null = null
let installed = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    offer = e as InstallOffer
    tell()
  })
  window.addEventListener('appinstalled', () => {
    offer = null
    installed = true
    tell()
  })
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useInstall() {
  const has = useSyncExternalStore(subscribe, () => offer !== null)
  const done = useSyncExternalStore(subscribe, () => installed)
  return {
    installed: done,
    /** Null where the browser has no button to give. True once the person said yes. */
    install: has
      ? async () => {
          const o = offer
          if (!o) return false
          offer = null // an offer works once
          await o.prompt()
          const { outcome } = await o.userChoice
          tell()
          return outcome === 'accepted'
        }
      : null,
  }
}
