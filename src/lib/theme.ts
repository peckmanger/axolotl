import { useSyncExternalStore } from 'react'

// Light or dark, following the system unless you pin one.
//
// The whole design runs on CSS variables, so a theme is one attribute on
// <html>: nothing is set means "follow the system", and data-theme pins it.
// The choice is a per-device preference, so it lives in localStorage and
// never travels to the folder or the server.

export type Theme = 'system' | 'light' | 'dark'
const KEY = 'axolotl:theme'
const listeners = new Set<() => void>()
let cache: Theme | null = null

export function theme(): Theme {
  if (cache) return cache
  try {
    const v = localStorage.getItem(KEY)
    cache = v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    cache = 'system'
  }
  return cache
}

/** True when the page is actually dark right now, whichever way it got there. */
export function isDark(): boolean {
  const t = theme()
  if (t !== 'system') return t === 'dark'
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

/** Puts the choice on <html> and keeps the browser chrome in step. */
export function applyTheme() {
  if (typeof document === 'undefined') return
  const t = theme()
  const root = document.documentElement
  if (t === 'system') root.removeAttribute('data-theme')
  else root.dataset.theme = t
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', isDark() ? '#0d0d0d' : '#ffffff')
}

export function setTheme(t: Theme) {
  cache = t
  try {
    if (t === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    // private window: the choice still holds for this session
  }
  applyTheme()
  for (const fn of listeners) fn()
}

/** Applies the saved choice and keeps following the system while it is 'system'. */
export function startTheme() {
  applyTheme()
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (theme() === 'system') applyTheme()
    for (const fn of listeners) fn()
  })
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => theme(),
    () => 'system' as Theme,
  )
}
