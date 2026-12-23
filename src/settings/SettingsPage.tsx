import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, useParams } from 'react-router-dom'
import { PageHead } from '../pages/Page'
import { useStorage } from '../storage/StorageProvider'
import { useLabState } from '../lab/useLab'
import { SETTINGS_SECTIONS, settingsSection } from './sections'

// Settings, in parts. On the Mac the parts are a list down the left, like the
// protocol library's folders. On the phone /settings is that list on its own,
// one row per part with what is in it, and each part opens as its own page
// with a way back to the list (like the iPhone's own Settings).

/** The same width as the phone layout in app.css (max-width: 899px). */
const PHONE = '(max-width: 899px)'
function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE)
    if (!mq) return
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

export function SettingsPage() {
  const { section } = useParams()
  const { storage, folder } = useStorage()
  const needsFolder = storage.role === 'master' && folder.state !== 'ready'
  const phone = usePhone()
  const shown = settingsSection(section)
  const admin = !!useLabState()?.admin
  const listed = SETTINGS_SECTIONS.filter((s) => admin || !s.adminOnly)

  if (!shown && phone) {
    return (
      <>
        <PageHead crumb="Axolotl" title="Settings" />
        <div className="page">
          <nav className="settings-list" aria-label="Settings">
            {listed.map((s) => (
              <Link key={s.id} to={`/settings/${s.id}`} className="settings-list-item">
                <span className="grow">
                  <strong>
                    {s.label}
                    {s.id === 'storage' && needsFolder && <em className="warn-dot"> !</em>}
                  </strong>
                  <small>{s.blurb}</small>
                </span>
                <span className="settings-list-go" aria-hidden="true">
                  ›
                </span>
              </Link>
            ))}
          </nav>
        </div>
      </>
    )
  }
  // /settings on its own opens Storage while the folder needs attention, so
  // the warning in the sidebar leads straight to the fix.
  if (!shown) return <Navigate to={`/settings/${needsFolder ? 'storage' : 'appearance'}`} replace />

  return (
    <>
      <PageHead crumb="Settings" title={shown.label} tabTitle="Settings" />
      <div className="page wide">
        <div className="settings">
          {phone ? (
            <Link to="/settings" className="settings-back">
              ‹ All settings
            </Link>
          ) : (
            <nav className="tree settings-nav" aria-label="Settings">
              {listed.map((s) => (
                <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => `tree-item${isActive ? ' on' : ''}`} title={s.blurb}>
                  <span className="grow">{s.label}</span>
                  {s.id === 'storage' && needsFolder && <em className="warn-dot">!</em>}
                </NavLink>
              ))}
            </nav>
          )}
          <div className="settings-body">{shown.render()}</div>
        </div>
      </div>
    </>
  )
}
