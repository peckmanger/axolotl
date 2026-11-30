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

export const NAV = [
  { to: '/', label: 'Today', short: 'Today' },
  { to: '/projects', label: 'Projects', short: 'Proj' },
  { to: '/experiments', label: 'Experiments', short: 'Exp' },
  { to: '/protocols', label: 'Protocols', short: 'Proto' },
  { to: '/book', label: 'Lab book', short: 'Book' },
  { to: '/plan', label: 'Calendar & to-dos', short: 'Plan' },
  { to: '/calc', label: 'Calculators', short: 'Calc' },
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
        <Outlet />
      </div>
      <nav className="tabbar" aria-label="Main navigation">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            {n.short}
          </NavLink>
        ))}
        <NavLink to="/settings">More</NavLink>
      </nav>
    </div>
  )
}
