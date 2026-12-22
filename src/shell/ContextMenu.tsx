import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { pinOfPath, togglePin, isPinned, type Pin } from './pins'
import { useTabs } from './tabs'
import { useDeleteItem } from './deleteFromMenu'
import { clearAlert } from '../lib/clearedAlerts'

// The app's own right-click menu.
//
// The browser's menu is about the browser (Save As, Inspect, Print), none of
// which you want while working in the app. This one is about what you
// clicked: a link can open in a new tab inside the app or be pinned, a tab
// can close the others, and anywhere else offers the page you are on.
//
// Typing fields keep the browser's menu, because spelling suggestions, paste
// and dictation live there. Shift + right-click always gives the browser's
// menu too, for anything this one leaves out.

export type MenuItem = { label: string; run: () => void; danger?: boolean; disabled?: boolean } | 'sep'

export interface MenuContext {
  /** An address inside the app, e.g. "/projects/abc". */
  link?: { path: string; text: string }
  /** A link that leaves the app. */
  external?: { href: string; text: string }
  /** A line of the alert area, and what it is about. */
  alert?: { about: string[]; passing?: boolean }
  /** The id of a tab in the strip. */
  tabId?: string
  /** Text selected when the menu opened. */
  selection?: string
}

/** Whether the browser's own menu is the better one here. */
export function wantsNativeMenu(target: Element | null, shiftKey: boolean): boolean {
  if (shiftKey || !target) return true
  return !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-native-menu]')
}

/** The app path of an absolute URL, or null when it leaves the app. */
export function appPath(href: string, origin: string, base: string): string | null {
  let url: URL
  try {
    url = new URL(href, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  const b = base.endsWith('/') ? base : `${base}/`
  if (!(url.pathname + '/').startsWith(b)) return null
  return `/${url.pathname.slice(b.length)}${url.search}`
}

/** What sits under the pointer, read from the page. */
export function contextOf(target: Element, origin: string, base: string, selection: string): MenuContext {
  const ctx: MenuContext = {}
  if (selection.trim()) ctx.selection = selection
  const tab = target.closest<HTMLElement>('[data-tab-id]')
  if (tab?.dataset.tabId) ctx.tabId = tab.dataset.tabId
  const alert = target.closest<HTMLElement>('[data-alert]')
  if (alert?.dataset.alert) ctx.alert = JSON.parse(alert.dataset.alert) as MenuContext['alert']
  const a = target.closest<HTMLAnchorElement>('a[href]')
  if (a) {
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 48)
    const path = appPath(a.href, origin, base)
    if (path !== null) ctx.link = { path, text }
    else if (/^(https?|mailto):/i.test(a.href)) ctx.external = { href: a.href, text }
  }
  return ctx
}

const pinLabel = (p: Pin) => ({ project: 'project', experiment: 'experiment', protocol: 'protocol', note: 'note' })[p.kind]

/** The items for a context, given what the app can do. */
export function menuItems(
  ctx: MenuContext,
  here: string,
  act: {
    open: (path: string) => void
    openTab: (path: string, title: string) => void
    copy: (text: string) => void
    urlOf: (path: string) => string
    back: () => void
    forward: () => void
    reload: () => void
    closeTab: (id: string) => void
    closeOthers: (id: string) => void
    duplicateTab: (id: string) => void
    tabCount: number
    /** The name of the tab you are in, for a copy of it. */
    hereTitle: string
    pinned: (p: Pin) => boolean
    togglePin: (p: Pin) => void
    /** Delete (or archive) what a path shows, when that is possible here. */
    remove?: (path: string) => MenuItem | MenuItem[] | null
    /** Take an alert off the list. */
    clearAlert?: (alert: NonNullable<MenuContext['alert']>) => void
  },
): { title?: string; items: MenuItem[] } {
  const items: MenuItem[] = []
  const pinItem = (p: Pin | null, what: string): MenuItem[] =>
    p ? [{ label: act.pinned(p) ? `Unpin ${what}` : `Pin ${what} to the sidebar`, run: () => act.togglePin(p) }] : []

  if (ctx.selection) items.push({ label: 'Copy', run: () => act.copy(ctx.selection!) }, 'sep')

  if (ctx.tabId) {
    items.push(
      { label: 'Duplicate tab', run: () => act.duplicateTab(ctx.tabId!) },
      { label: 'Close other tabs', run: () => act.closeOthers(ctx.tabId!), disabled: act.tabCount < 2 },
      { label: 'Close tab', run: () => act.closeTab(ctx.tabId!), disabled: act.tabCount < 2 },
    )
    return { title: 'Tab', items }
  }

  if (ctx.alert && ctx.link && act.clearAlert) {
    const { alert, link } = ctx
    items.push({ label: 'Open', run: () => act.open(link.path) }, { label: 'Clear', run: () => act.clearAlert!(alert) })
    return { title: link.text || undefined, items }
  }

  if (ctx.link) {
    const { path, text } = ctx.link
    const pin = pinOfPath(path)
    items.push(
      { label: 'Open', run: () => act.open(path) },
      { label: 'Open in new tab', run: () => act.openTab(path, text || 'New tab') },
      ...pinItem(pin, pin ? pinLabel(pin) : ''),
      'sep',
      { label: 'Copy link', run: () => act.copy(act.urlOf(path)) },
    )
    const del = act.remove?.(path)
    if (del) items.push('sep', ...[del].flat())
    return { title: text || undefined, items }
  }

  if (ctx.external) {
    items.push(
      { label: 'Open in the browser', run: () => window.open(ctx.external!.href, '_blank', 'noopener,noreferrer') },
      { label: 'Copy link address', run: () => act.copy(ctx.external!.href) },
    )
    return { title: ctx.external.text || undefined, items }
  }

  const pin = pinOfPath(here)
  items.push(
    { label: 'Back', run: act.back },
    { label: 'Forward', run: act.forward },
    'sep',
    { label: 'Open this page in a new tab', run: () => act.openTab(here, act.hereTitle) },
    ...pinItem(pin, `this ${pin ? pinLabel(pin) : 'page'}`),
    { label: 'Copy link to this page', run: () => act.copy(act.urlOf(here)) },
    'sep',
    { label: 'Reload', run: act.reload },
  )
  const del = act.remove?.(here)
  if (del) items.push('sep', ...[del].flat())
  return { items }
}

interface Open {
  x: number
  y: number
  title?: string
  items: MenuItem[]
}

export function ContextMenu() {
  const navigate = useNavigate()
  const location = useLocation()
  const tabs = useTabs()
  const deleteItem = useDeleteItem()
  const [menu, setMenu] = useState<Open | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const here = location.pathname + location.search
  const base = import.meta.env.BASE_URL || '/'

  const close = useCallback(() => {
    setMenu(null)
    setPos(null)
  }, [])

  // Kept in a ref so the one document listener always sees the current tabs and page.
  const build = useRef<(e: MouseEvent) => Open | null>(() => null)
  build.current = (e) => {
    const target = e.target instanceof Element ? e.target : null
    if (wantsNativeMenu(target, e.shiftKey)) return null
    const ctx = contextOf(target!, window.location.origin, base, window.getSelection()?.toString() ?? '')
    const tabOf = (id: string) => tabs.tabs.find((t) => t.id === id)
    const { title, items } = menuItems(ctx, here, {
      open: (p) => navigate(p),
      openTab: (p, t) => tabs.openTab(p, t),
      copy: (t) => void navigator.clipboard?.writeText(t).catch(() => undefined),
      urlOf: (p) => `${window.location.origin}${base.replace(/\/$/, '')}${p}`,
      back: () => navigate(-1),
      forward: () => navigate(1),
      reload: () => window.location.reload(),
      closeTab: (id) => tabs.closeTab(id),
      closeOthers: (id) => tabs.closeOthers(id),
      duplicateTab: (id) => {
        const t = tabOf(id)
        if (t) tabs.openTab(t.path, t.title)
      },
      tabCount: tabs.tabs.length,
      hereTitle: tabs.tabs.find((t) => t.id === tabs.activeId)?.title ?? 'New tab',
      pinned: (p) => isPinned(p.kind, p.id),
      togglePin: (p) => togglePin(p.kind, p.id),
      remove: deleteItem,
      clearAlert,
    })
    return { x: e.clientX, y: e.clientY, title, items }
  }

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const next = build.current(e)
      if (!next) {
        close()
        return
      }
      e.preventDefault()
      setPos(null)
      setMenu(next)
    }
    document.addEventListener('contextmenu', onMenu)
    return () => document.removeEventListener('contextmenu', onMenu)
  }, [close])

  // Anything else closes it: a click elsewhere, Escape, scrolling, resizing,
  // or the window losing focus.
  useEffect(() => {
    if (!menu) return
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', close, true)
    }
  }, [menu, close])

  useEffect(close, [here, close])

  // ⌘-click (Ctrl-click on Windows) or a middle click on a link inside the
  // app opens it in a tab of the app, as it would in a browser.
  const openRef = useRef(tabs.openTab)
  openRef.current = tabs.openTab
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const extra = e.button === 1 || (e.button === 0 && (e.metaKey || e.ctrlKey))
      if (!extra || !(e.target instanceof Element)) return
      const a = e.target.closest<HTMLAnchorElement>('a[href]')
      if (!a || a.target === '_blank') return
      const path = appPath(a.href, window.location.origin, base)
      if (path === null) return
      e.preventDefault()
      e.stopPropagation()
      const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 48)
      openRef.current(path, text || 'New tab')
    }
    // Capture, so the router's own link handler never sees it.
    document.addEventListener('click', onClick, true)
    document.addEventListener('auxclick', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', onClick, true)
    }
  }, [base])

  // Opens where you clicked, moved back inside the window when it would spill over.
  useLayoutEffect(() => {
    if (!menu || !box.current) return
    const r = box.current.getBoundingClientRect()
    const left = Math.max(4, Math.min(menu.x, window.innerWidth - r.width - 4))
    const top = Math.max(4, menu.y + r.height > window.innerHeight - 4 ? menu.y - r.height : menu.y)
    setPos({ left, top })
    box.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [menu])

  if (!menu) return null

  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
  }

  return (
    <div
      ref={box}
      className="ctxmenu"
      role="menu"
      aria-label={menu.title ?? 'Menu'}
      style={pos ? { left: pos.left, top: pos.top } : { left: menu.x, top: menu.y, visibility: 'hidden' }}
      onKeyDown={move}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.title && <div className="ctxmenu-title">{menu.title}</div>}
      {menu.items.map((it, i) =>
        it === 'sep' ? (
          i > 0 && i < menu.items.length - 1 && menu.items[i - 1] !== 'sep' ? <div key={i} className="ctxmenu-sep" role="separator" /> : null
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={it.danger ? 'danger' : undefined}
            disabled={it.disabled}
            onClick={() => {
              close()
              it.run()
            }}
          >
            {it.label}
          </button>
        ),
      )}
    </div>
  )
}
