import { showCode } from '../domain/codes'
import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { applyUpdate, onUpdate } from '../lib/update'
import { useStorage } from '../storage/StorageProvider'
import { APP_NAME, Mark } from './Brand'
import { FolderBanner } from './FolderBanner'
import { SyncLine } from './SyncLine'
import { TimerBar } from '../runs/TimerBar'
import { TabStrip } from './tabs'
import { usePins, unpin } from './pins'
import { useExperiments, useProjects } from '../projects/ProjectsPages'
import { Renumber } from '../projects/Renumber'
import { ScrollTop } from './ScrollTop'
import { NavIcon, type IconName } from './NavIcons'

export const NAV: { to: string; label: string; short: string; icon: IconName; phone?: boolean }[] = [
  { to: '/', label: 'Today', short: 'Today', icon: 'today', phone: true },
  { to: '/projects', label: 'Projects', short: 'Proj', icon: 'projects' },
  { to: '/experiments', label: 'Experiments', short: 'Exp', icon: 'experiments', phone: true },
  { to: '/protocols', label: 'Protocols', short: 'Proto', icon: 'protocols' },
  { to: '/notes', label: 'Notes', short: 'Notes', icon: 'notes', phone: true },
  { to: '/book', label: 'Lab book', short: 'Book', icon: 'book' },
  { to: '/cultures', label: 'Cultures', short: 'Cult', icon: 'cultures' },
  { to: '/plan', label: 'Calendar & to-dos', short: 'Plan', icon: 'plan', phone: true },
  { to: '/calc', label: 'Calculators', short: 'Calc', icon: 'calc', phone: true },
]

/** What you pinned, in the order you pinned it. Anything deleted drops out. */
function Pinned() {
  const projects = useProjects().live
  const experiments = useExperiments().live
  const items = usePins()
    .map((p) =>
      p.kind === 'project'
        ? projects.filter((x) => x.id === p.id).map((x) => ({ ...p, to: `/projects/${x.id}`, code: x.code, name: x.name, colour: x.colour }))[0]
        : experiments.filter((x) => x.id === p.id).map((x) => ({ ...p, to: `/experiments/${x.id}`, code: x.code, name: x.name, colour: projects.find((q) => q.id === x.project_id)?.colour ?? '#0b0b0b' }))[0],
    )
    .filter((x) => x !== undefined)
  if (!items.length) return null
  return (
    <>
      <div className="navlbl">Pinned</div>
      {items.map((i) => (
        <NavLink key={`${i.kind}:${i.id}`} to={i.to} className="pinned">
          <span className="pin-dot" style={{ ['--k' as string]: i.colour }} aria-hidden="true" />
          <span className="pin-name">
            <b className="num">{showCode(i.code)}</b> {i.name}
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
  const rest = NAV.filter((n) => !n.phone)
  return (
    <>
      {more && (
        <>
          <div className="sheet-scrim" onClick={() => setMore(false)} aria-hidden="true" />
          <div className="sheet" role="dialog" aria-label="More">
            {rest.map((n) => (
              <NavLink key={n.to} to={n.to} onClick={() => setMore(false)}>
                <NavIcon name={n.icon} />
                {n.label}
              </NavLink>
            ))}
            <NavLink to="/settings" onClick={() => setMore(false)}>
              <NavIcon name="settings" />
              Storage &amp; security{needsFolder && <em>!</em>}
            </NavLink>
          </div>
        </>
      )}
      <nav className="tabbar" aria-label="Main navigation">
        {NAV.filter((n) => n.phone).map((n) => (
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

export function AppShell() {
  const { storage, folder } = useStorage()
  const [update, setUpdate] = useState(false)
  useEffect(() => onUpdate(setUpdate), [])
  return (
    <div className="shell">
      <aside className="side" aria-label="Main navigation">
        <div className="brand">
          <Mark />
          {APP_NAME}
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              {n.label}
            </NavLink>
          ))}
          <Pinned />
          <div className="navlbl">This device</div>
          <NavLink to="/settings">
            Storage & security
            {storage.role === 'master' && folder.state !== 'ready' && <em>!</em>}
          </NavLink>
        </nav>
        <div className="status">
          <SyncLine />
          {storage.role === 'master' && (
            <NavLink to="/settings">
              <span className={`tag ${folder.state === 'ready' ? 'ok' : 'warn'}`}>{folder.state === 'ready' ? folder.name : 'Folder not connected'}</span>
            </NavLink>
          )}
        </div>
      </aside>
      {/* iPhone: a solid strip the height of the status bar, so the system's
          blur at the top edge has a flat colour to work on instead of the
          first line of the page. (It is why the blur disappears while a timer
          bar is showing: that bar is already solid up there.) */}
      <div className="statusbar" aria-hidden="true" />
      <div className="main">
        {update && (
          <div className="banner" role="status">
            <span>A new version of Axolotl is ready</span>
            <button className="btn primary" onClick={applyUpdate}>
              Reload
            </button>
          </div>
        )}
        <FolderBanner />
        <TimerBar />
        <TabStrip />
        <Renumber />
        <ScrollTop />
        <Outlet />
      </div>
      <PhoneBar />
    </div>
  )
}
