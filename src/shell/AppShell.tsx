import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { applyUpdate, onUpdate } from '../lib/update'
import { useStorage } from '../storage/StorageProvider'
import { APP_NAME, Mark } from './Brand'
import { FolderBanner } from './FolderBanner'
import { SyncLine } from './SyncLine'
import { TimerBar } from '../runs/TimerBar'

export const NAV = [
  { to: '/', label: 'Today', short: 'Today' },
  { to: '/projects', label: 'Projects', short: 'Proj' },
  { to: '/protocols', label: 'Protocols', short: 'Proto' },
  { to: '/book', label: 'Lab book', short: 'Book' },
  { to: '/plan', label: 'Calendar & to-dos', short: 'Plan' },
  { to: '/calc', label: 'Calculators', short: 'Calc' },
]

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
