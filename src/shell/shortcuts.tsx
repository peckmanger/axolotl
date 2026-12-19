import { useEffect, useSyncExternalStore } from 'react'
import { PLATFORM } from '../lib/platform'
import { useTabs } from './tabs'

// Keyboard shortcuts (V2.4.0). Option (Alt) with a key, so they never clash
// with typing or with the browser's own ⌘ shortcuts. Read by physical key
// (e.code), because Option turns T into † and Space into a non-breaking space
// on a Mac. They can be switched off in Settings → Keyboard shortcuts.

const KEY = 'axolotl:shortcuts'
const listeners = new Set<() => void>()
let cached: boolean | null = null

export function shortcutsOn(): boolean {
  if (cached !== null) return cached
  try {
    cached = localStorage.getItem(KEY) !== 'off'
  } catch {
    cached = true
  }
  return cached
}

export function setShortcutsOn(on: boolean) {
  cached = on
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // private window
  }
  listeners.forEach((l) => l())
}

export function useShortcutsOn(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    shortcutsOn,
    shortcutsOn,
  )
}

const mac = PLATFORM.os === 'mac' || PLATFORM.os === 'ios'
/** Option on a Mac, Alt elsewhere, as the keyboard prints it. */
export const opt = (key: string) => (mac ? `⌥${key}` : `Alt+${key}`)

export const SHORTCUTS: { keys: string; what: string }[] = [
  { keys: opt('Space'), what: 'Search, in a new tab' },
  { keys: opt('T'), what: 'New tab' },
  { keys: opt('W'), what: 'Close this tab' },
  { keys: `${opt('[')}  ${opt(']')}`, what: 'Previous or next tab' },
  { keys: `${opt('1')} … ${opt('9')}`, what: 'Go to tab 1 to 9' },
  { keys: '/', what: 'On the Search page: back to the search bar' },
]

export type ShortcutAction = { do: 'search' } | { do: 'new' } | { do: 'close' } | { do: 'step'; by: -1 | 1 } | { do: 'go'; to: number }

/** What a key press asks for, or null. Pure, so it can be tested without a page. */
export function actionFor(e: Pick<KeyboardEvent, 'altKey' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'code'>): ShortcutAction | null {
  if (!e.altKey || e.metaKey || e.ctrlKey) return null
  switch (e.code) {
    case 'Space':
      return { do: 'search' }
    case 'KeyT':
      return { do: 'new' }
    case 'KeyW':
      return { do: 'close' }
    case 'BracketLeft':
      return { do: 'step', by: -1 }
    case 'BracketRight':
      return { do: 'step', by: 1 }
  }
  const digit = /^Digit([1-9])$/.exec(e.code)
  return digit ? { do: 'go', to: Number(digit[1]) - 1 } : null
}

/** Listens for the shortcuts while the app is open. */
export function Shortcuts() {
  const on = useShortcutsOn()
  const { tabs, activeId, select, closeTab, openTab } = useTabs()
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent) => {
      const a = actionFor(e)
      if (!a) return
      e.preventDefault()
      const at = tabs.findIndex((t) => t.id === activeId)
      switch (a.do) {
        case 'search':
          return openTab('/search', 'Search')
        case 'new':
          return openTab('/', 'Today')
        case 'close':
          return closeTab(activeId)
        case 'step': {
          const next = tabs[(at + a.by + tabs.length) % tabs.length]
          return next && select(next.id)
        }
        case 'go':
          return tabs[a.to] && select(tabs[a.to].id)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [on, tabs, activeId, select, closeTab, openTab])
  return null
}
