import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { NavIcon } from './NavIcons'

// Tabs inside the app, not in the browser.
//
// The app is installed on the Mac and on the phone, where there is no browser
// chrome to hold tabs, and opening a real second window loses the connected
// folder handle and the running timers. So the window keeps one router and a
// strip of tabs above the page: each tab remembers a path and a name, and
// switching tabs is an ordinary navigation.
//
// Only the active tab is mounted. Anything that must survive a switch belongs
// in storage, or in the pending-answer store the calculator uses.

export interface AppTab {
  id: string
  path: string
  /** What the strip shows. Pages set it from their own title. */
  title: string
}

interface TabsApi {
  tabs: AppTab[]
  activeId: string
  /** Opens a path in a new tab beside the current one and goes to it. */
  openTab: (path: string, title?: string) => void
  /** Opens in a new tab only if that path is not already open. */
  revealTab: (path: string, title?: string) => void
  closeTab: (id: string) => void
  /** Closes every tab but this one, and goes to it. */
  closeOthers: (id: string) => void
  /** Renames the active tab. Pages call this through `useTabTitle`. */
  setTitle: (title: string) => void
  select: (id: string) => void
}

const Ctx = createContext<TabsApi | null>(null)

const KEY = 'axolotl:tabs'
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()))

const firstTab = (path: string): AppTab => ({ id: newId(), path, title: 'Today' })

function load(path: string): { tabs: AppTab[]; activeId: string } {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw) as { tabs: AppTab[]; activeId: string }
      if (Array.isArray(saved.tabs) && saved.tabs.length) {
        // The address bar wins on a reload: whatever path the window was
        // reopened at belongs to the tab that was active.
        const tabs = saved.tabs.map((t) => (t.id === saved.activeId ? { ...t, path } : t))
        return { tabs, activeId: saved.activeId }
      }
    }
  } catch {
    // no session storage (private window): start fresh
  }
  const t = firstTab(path)
  return { tabs: [t], activeId: t.id }
}

export function TabsProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const here = location.pathname + location.search
  const [state, setState] = useState(() => load(here))
  // Set when this provider is the one navigating, so the effect below does not
  // treat its own navigation as the user following a link inside a tab.
  const going = useRef<string | null>(null)

  // A link followed inside a tab keeps that tab and changes its path.
  useEffect(() => {
    if (going.current === here) {
      going.current = null
      return
    }
    setState((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, path: here } : t)) }))
  }, [here])

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      // nothing to do: tabs simply do not survive a reload
    }
  }, [state])

  const go = useCallback(
    (path: string) => {
      // Selecting the tab you are already on is not a navigation, and marking
      // one that never happens would swallow the next link you follow.
      if (path === here) {
        going.current = null
        return
      }
      going.current = path
      navigate(path)
    },
    [navigate, here],
  )

  const api = useMemo<TabsApi>(
    () => ({
      tabs: state.tabs,
      activeId: state.activeId,
      openTab(path, title = 'New tab') {
        const tab: AppTab = { id: newId(), path, title }
        setState((s) => {
          const at = s.tabs.findIndex((t) => t.id === s.activeId)
          const tabs = [...s.tabs]
          tabs.splice(at + 1, 0, tab)
          return { tabs, activeId: tab.id }
        })
        go(path)
      },
      revealTab(path, title = 'New tab') {
        const open = state.tabs.find((t) => t.path === path)
        if (open) {
          setState((s) => ({ ...s, activeId: open.id }))
          go(open.path)
        } else api.openTab(path, title)
      },
      closeTab(id) {
        if (state.tabs.length === 1) return
        const at = state.tabs.findIndex((t) => t.id === id)
        if (at < 0) return
        const tabs = state.tabs.filter((t) => t.id !== id)
        if (id !== state.activeId) {
          setState({ tabs, activeId: state.activeId })
          return
        }
        const next = tabs[Math.min(at, tabs.length - 1)]
        setState({ tabs, activeId: next.id })
        go(next.path)
      },
      closeOthers(id) {
        const keep = state.tabs.find((t) => t.id === id)
        if (!keep) return
        setState({ tabs: [keep], activeId: keep.id })
        if (id !== state.activeId) go(keep.path)
      },
      setTitle(title) {
        setState((s) => (s.tabs.find((t) => t.id === s.activeId)?.title === title ? s : { ...s, tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, title } : t)) }))
      },
      select(id) {
        const tab = state.tabs.find((t) => t.id === id)
        if (!tab) return
        setState((s) => ({ ...s, activeId: id }))
        go(tab.path)
      },
    }),
    [state, go],
  )

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useTabs(): TabsApi {
  const c = useContext(Ctx)
  // Outside a provider (tests that render one page on its own) everything
  // still works; opening a tab is then an ordinary navigation.
  if (!c) throw new Error('useTabs outside TabsProvider')
  return c
}

/** Opens a path in a new tab, or navigates when there are no tabs (tests). */
export function useOpenTab() {
  const c = useContext(Ctx)
  const navigate = useNavigate()
  return useCallback((path: string, title?: string) => (c ? c.openTab(path, title) : navigate(path)), [c, navigate])
}

/**
 * Closes the tab this page is in and goes back to the one beside it. With no
 * tabs open (one tab, or a test) it simply goes back.
 */
export function useCloseThisTab() {
  const c = useContext(Ctx)
  const navigate = useNavigate()
  return useCallback(() => {
    if (c && c.tabs.length > 1) c.closeTab(c.activeId)
    else navigate(-1)
  }, [c, navigate])
}

/** Names the tab this page is in. Called by `PageHead`, so pages get it free. */
export function useTabTitle(title: string) {
  const c = useContext(Ctx)
  const set = c?.setTitle
  useEffect(() => {
    if (set && title) set(title)
  }, [set, title])
}

/**
 * The strip itself. Always there, on the Mac and the phone, so + is always one
 * click away; a new tab starts on Today. With one tab open it has no ×, since
 * closing the last tab would leave nothing to show.
 */
export function TabStrip() {
  const { tabs, activeId, select, closeTab, openTab } = useTabs()
  const one = tabs.length === 1
  // The open tab scrolls into view when the strip is wider than the window.
  useEffect(() => {
    document.querySelector(`.tabstrip [data-tab-id="${activeId}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])
  return (
    <div className="tabstrip" role="tablist" aria-label="Open tabs">
      {tabs.map((t) => (
        <div key={t.id} className={`tabstrip-tab${t.id === activeId ? ' on' : ''}`} data-tab-id={t.id}>
          <button
            role="tab"
            aria-selected={t.id === activeId}
            onClick={() => select(t.id)}
            // Middle click closes, as in every browser.
            onAuxClick={(e) => e.button === 1 && !one && closeTab(t.id)}
            title={t.title}
          >
            {t.title}
          </button>
          {!one && (
            <button className="tabstrip-x" aria-label={`Close ${t.title}`} onClick={() => closeTab(t.id)}>
              ×
            </button>
          )}
        </div>
      ))}
      <button className="tabstrip-new" aria-label="New tab" title="New tab (opens Today)" onClick={() => openTab('/', 'Today')}>
        +
      </button>
      <button className="tabstrip-new tabstrip-search" aria-label="Search in a new tab" title="Search, in a new tab" onClick={() => openTab('/search', 'Search')}>
        <NavIcon name="search" />
      </button>
    </div>
  )
}
