import { showCode } from '../domain/codes'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useMatch } from 'react-router-dom'
import { applyUpdate, onUpdate } from '../lib/update'
import { useStorage } from '../storage/StorageProvider'
import { APP_NAME, Mark } from './Brand'
import { FolderBanner } from './FolderBanner'
import { SyncLine } from './SyncLine'
import { TimerBar } from '../runs/TimerBar'
import { TabStrip } from './tabs'
import { ContextMenu } from './ContextMenu'
import { usePins, unpin, pin as addPin, movePin, pinOfPath, type PinKind } from './pins'
import { useExperiments, useProjects, useTemplates } from '../projects/ProjectsPages'
import { useNotes } from '../notes/NotesPages'
import { noteTitle } from '../domain/notes'
import { Renumber } from '../projects/Renumber'
import { CultureReminders } from '../cultures/CultureReminders'
import { MouseReminders } from '../mice/MouseReminders'
import { ScrollTop } from './ScrollTop'
import { NavIcon, type IconName } from './NavIcons'
import { createPortal } from 'react-dom'
import { desktopEntries, phoneEntries, useNavPrefs } from './navPrefs'
import { WorkingHoursSync } from '../lib/workingHoursStore'
import { MouseRulesSync } from '../lib/mouseStore'
import { ParasiteLinesSync } from '../lib/parasiteStore'
import { PaperSettingsSync } from '../papers/usePapers'
import { usePlanLabel } from '../domain/planView'
import { Shortcuts } from './shortcuts'
import { AccountChip, AvatarAssign } from '../account/Avatar'
import { LabProfileSync } from '../lab/LabSettings'
import { Alerts } from './Alerts'
import { SelectMenus } from './SelectMenu'
import { hasDrag, readDrag, useLinkDragging } from './dragDrop'

export interface NavPlace {
  to: string
  label: string
  short: string
  icon: IconName
  phone?: boolean
  /** Not offered on the phone at all: what it shows never leaves the computer. */
  computerOnly?: boolean
}

export const NAV: NavPlace[] = [
  { to: '/', label: 'Today', short: 'Today', icon: 'today', phone: true },
  { to: '/search', label: 'Search', short: 'Search', icon: 'search' },
  { to: '/projects', label: 'Projects', short: 'Proj', icon: 'projects' },
  { to: '/experiments', label: 'Experiments', short: 'Exp', icon: 'experiments', phone: true },
  { to: '/protocols', label: 'Protocols', short: 'Proto', icon: 'protocols' },
  { to: '/notes', label: 'Notes', short: 'Notes', icon: 'notes' },
  { to: '/papers', label: 'Papers', short: 'Paper', icon: 'papers', computerOnly: true },
  { to: '/book', label: 'Lab book', short: 'Book', icon: 'book' },
  { to: '/cultures', label: 'Cultures', short: 'Cult', icon: 'cultures' },
  { to: '/reagents', label: 'Reagents', short: 'Reag', icon: 'reagents' },
  { to: '/recipes', label: 'Recipes', short: 'Recip', icon: 'recipes' },
  { to: '/samples', label: 'Samples', short: 'Samp', icon: 'samples' },
  { to: '/mice', label: 'Mouse House', short: 'Mice', icon: 'mice' },
  { to: '/plasmids', label: 'Plasmids', short: 'DNA', icon: 'plasmids' },
  { to: '/primers', label: 'Primers', short: 'Prim', icon: 'primers' },
  { to: '/calendar', label: 'Calendar', short: 'Cal', icon: 'plan', phone: true },
  { to: '/shared', label: 'Shared with me', short: 'Shared', icon: 'people' },
  { to: '/todos', label: 'To-dos', short: 'To-do', icon: 'todos', phone: true },
  { to: '/calc', label: 'Calculators', short: 'Calc', icon: 'calc' },
]

/** The places this device has. */
export function usePlaces(): NavPlace[] {
  const { storage } = useStorage()
  return storage.role === 'viewer' ? NAV.filter((n) => !n.computerOnly) : NAV
}

/** NAV with the first place named after the view it opens on (Settings → Plan overview). */
function useNav(): NavPlace[] {
  const { label, short } = usePlanLabel()
  return usePlaces().map((n) => (n.to === '/' ? { ...n, label, short } : n))
}

/** What you pinned, in the order you pinned it. Anything deleted or archived drops out. */
function Pinned() {
  const projects = useProjects().live
  const experiments = useExperiments().live
  const templates = useTemplates()
  const notes = useNotes()
  const colourOf = (projectId: string | null | undefined) => projects.find((q) => q.id === projectId)?.colour ?? 'var(--ink)'
  const items = usePins()
    .map((p) => {
      switch (p.kind) {
        case 'project': {
          const x = projects.find((x) => x.id === p.id)
          return x && { ...p, to: `/projects/${x.id}`, code: showCode(x.code), name: x.name, colour: x.colour }
        }
        case 'experiment': {
          const x = experiments.find((x) => x.id === p.id)
          return x && { ...p, to: `/experiments/${x.id}`, code: showCode(x.code), name: x.name, colour: colourOf(x.project_id) }
        }
        case 'protocol': {
          const t = templates.find((t) => t.templateId === p.id && !t.archived)
          return t && { ...p, to: `/protocols/${t.templateId}`, code: 'P', name: t.latest.name, colour: 'var(--ink)' }
        }
        case 'note': {
          const n = notes.find((n) => n.id === p.id && !n.deleted_at)
          return n && { ...p, to: `/notes/${n.id}`, code: 'N', name: noteTitle(n), colour: colourOf(n.project_id) }
        }
      }
    })
    .filter((x) => !!x)
  const [over, setOver] = useState<number | null>(null)
  // V2.11.0: a pin can be dragged up or down the list, and something dropped
  // between two pins is pinned there.
  const takeDrop = (e: React.DragEvent, at: number) => {
    e.preventDefault()
    e.stopPropagation()
    setOver(null)
    const moving = e.dataTransfer.getData('application/x-axolotl-pin')
    if (moving) {
      const [kind, ...rest] = moving.split(':')
      movePin(kind as PinKind, rest.join(':'), at)
      return
    }
    const item = readDrag(e.dataTransfer)
    const p = item && pinOfPath(item.path)
    if (p) {
      addPin(p.kind, p.id)
      movePin(p.kind, p.id, at)
    }
  }
  const takeOver = (e: React.DragEvent, at: number) => {
    if (!hasDrag(e.dataTransfer) && !e.dataTransfer.types.includes('application/x-axolotl-pin')) return
    e.preventDefault()
    e.stopPropagation()
    setOver(at)
  }
  if (!items.length) return null
  return (
    <>
      <div className="navlbl">Pinned</div>
      {items.map((i, at) => (
        <NavLink
          key={`${i.kind}:${i.id}`}
          to={i.to}
          className={`pinned${over === at ? ' dropping' : ''}`}
          draggable
          data-drag-title={`${i.code} ${i.name}`}
          onDragStart={(e) => e.dataTransfer.setData('application/x-axolotl-pin', `${i.kind}:${i.id}`)}
          onDragOver={(e) => takeOver(e, at)}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => takeDrop(e, at)}
        >
          <span className="pin-dot" style={{ ['--k' as string]: i.colour }} aria-hidden="true" />
          <span className="pin-name">
            <b className="num">{i.code}</b> {i.name}
          </span>
          <button
            className="pin-off"
            aria-label={`Unpin ${i.name}`}
            title="Unpin"
            onClick={(e) => {
              e.preventDefault()
              unpin(i.kind, i.id)
            }}
          >
            ×
          </button>
        </NavLink>
      ))}
    </>
  )
}

/**
 * The phone's bar holds the five places you go while running something; the
 * rest are a tap away under More, so nothing is out of reach. Icons, because
 * five words at that size are five abbreviations nobody reads.
 */
function PhoneBar() {
  const { storage, folder } = useStorage()
  const [more, setMore] = useState(false)
  const needsFolder = storage.role === 'master' && folder.state !== 'ready'
  // What is on the bar and what is under More are yours to choose (Settings → Sidebar).
  const { bar, more: rest } = phoneEntries(useNav(), useNavPrefs())
  return (
    <>
      {more && (
        <>
          <div className="more-scrim" onClick={() => setMore(false)} aria-hidden="true" />
          <div className="more-sheet" role="dialog" aria-label="More">
            {/* Three columns of tiles, so the places still to come fit without a long list. */}
            <div className="more-grid">
              {rest.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} className="more-tile" onClick={() => setMore(false)}>
                  <NavIcon name={n.icon} />
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </div>
            <NavLink to="/settings" className="more-settings" onClick={() => setMore(false)}>
              <NavIcon name="settings" />
              Settings{needsFolder && <em>!</em>}
            </NavLink>
          </div>
        </>
      )}
      <nav className="tabbar" aria-label="Main navigation">
        {bar.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} aria-label={n.label} title={n.label}>
            <NavIcon name={n.icon} />
            <small>{n.short}</small>
          </NavLink>
        ))}
        <button type="button" aria-label="More" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          <NavIcon name="more" />
          <small>More</small>
          {needsFolder && <em>!</em>}
        </button>
      </nav>
    </>
  )
}

/**
 * The sidebar's More: everything you keep out of the main list (Settings →
 * Sidebar). Opens to the right of the sidebar when the pointer rests on it,
 * or on a click or Enter, and closes when the pointer leaves, on Escape, or
 * once you pick a place.
 */
function SideMore({ items }: { items: typeof NAV }) {
  const [open, setOpen] = useState(false)
  const [top, setTop] = useState(0)
  const btn = useRef<HTMLButtonElement>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { pathname } = useLocation()
  const here = items.some((n) => (n.to === '/' ? pathname === '/' : pathname === n.to || pathname.startsWith(`${n.to}/`)))
  const show = () => {
    clearTimeout(closing.current)
    const r = btn.current?.getBoundingClientRect()
    // Keep the panel on screen: it starts level with the button, and moves up if the list would run off the bottom.
    if (r) setTop(Math.max(8, Math.min(r.top, window.innerHeight - 16 - items.length * 37)))
    setOpen(true)
  }
  const hide = () => {
    clearTimeout(closing.current)
    closing.current = setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => () => clearTimeout(closing.current), [])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (setOpen(false), btn.current?.focus())
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])
  if (!items.length) return null
  return (
    <div className="side-more" onMouseEnter={show} onMouseLeave={hide}>
      <button ref={btn} type="button" className={`side-more-btn${here ? ' here' : ''}${open ? ' open' : ''}`} aria-expanded={open} aria-haspopup="menu" onClick={() => (open ? setOpen(false) : show())}>
        <NavIcon name="more" />
        <span className="grow">More</span>
        <span aria-hidden="true">›</span>
      </button>
      {open &&
        // Drawn at the top of the page, not inside the sidebar: inside it, the
        // page's own sticky parts (tabs, calendar days, hour labels) were
        // painted over the menu and showed through it.
        createPortal(
        <div className="side-more-panel" role="menu" aria-label="More places" style={{ top }} onMouseEnter={show} onMouseLeave={hide}>
          {items.map((n) => (
            <NavLink key={n.to} role="menuitem" to={n.to} end={n.to === '/'} onClick={() => setOpen(false)}>
              <NavIcon name={n.icon} />
              {n.label}
            </NavLink>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}

export function AppShell() {
  const { storage, folder } = useStorage()
  const { main: nav, more: navMore } = desktopEntries(useNav(), useNavPrefs())
  const [update, setUpdate] = useState(false)
  // V2.11.0: anything with a link can be dragged; the sidebar lights up while
  // something that can be pinned is over it.
  const [pinning, setPinning] = useState(false)
  // A paper being read gets the whole width; the tabs above lead back.
  const reading = !!useMatch('/papers/:id') && storage.role === 'master'
  useLinkDragging()
  useEffect(() => onUpdate(setUpdate), [])
  // Things that stick to the top of the page (the calculator's result, the
  // builder's palette) sit just under the tabs, so they need their height.
  const chrome = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = chrome.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--chrome-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="shell">
      {!reading && <aside
        className={`side${pinning ? ' pinning' : ''}`}
        aria-label="Main navigation"
        onDragOver={(e) => {
          if (!hasDrag(e.dataTransfer)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setPinning(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPinning(false)
        }}
        onDrop={(e) => {
          setPinning(false)
          const item = readDrag(e.dataTransfer)
          const p = item && pinOfPath(item.path)
          if (!p) return
          e.preventDefault()
          addPin(p.kind, p.id)
        }}
      >
        <div className="brand">
          <Mark />
          {APP_NAME}
        </div>
        <nav className="nav">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className="nav-place">
              <NavIcon name={n.icon} />
              <span className="grow">{n.label}</span>
            </NavLink>
          ))}
          <SideMore items={navMore} />
          <Pinned />
          <div className="navlbl">This device</div>
          <NavLink to="/settings" className="nav-place">
            <NavIcon name="settings" />
            <span className="grow">Settings</span>
            {storage.role === 'master' && folder.state !== 'ready' && <em>!</em>}
          </NavLink>
        </nav>
        <Alerts />
        <div className="status">
          <AccountChip />
          <SyncLine />
          {storage.role === 'master' && (
            <NavLink to="/settings/storage">
              <span className={`tag ${folder.state === 'ready' ? 'ok' : 'warn'}`}>{folder.state === 'ready' ? folder.name : 'Folder not connected'}</span>
            </NavLink>
          )}
        </div>
      </aside>}
      <div className="main">
        {/* Everything that stays at the top while the page scrolls: on the
            iPhone it starts below the status bar and is solid all the way up,
            so the system's blur at the top edge sits on a flat colour and never
            on the tabs (it used to drift over them while scrolling). */}
        <div className="topchrome" ref={chrome}>
          {update && (
            <div className="banner" role="status">
              <span>A new version of Axolotl is ready</span>
              <button className="btn primary" onClick={applyUpdate}>
                Reload
              </button>
            </div>
          )}
          <TimerBar />
          <TabStrip />
          <Shortcuts />
          <AvatarAssign />
          <LabProfileSync />
        </div>
        <FolderBanner />
        <Renumber />
        <CultureReminders />
        <MouseReminders />
        <ScrollTop />
        <Outlet />
      </div>
      <PhoneBar />
      <ContextMenu />
      <SelectMenus />
      <WorkingHoursSync />
      <MouseRulesSync />
      <ParasiteLinesSync />
      <PaperSettingsSync />
    </div>
  )
}
