import { NavLink, Navigate, useParams } from 'react-router-dom'
import { PageHead } from '../pages/Page'
import { useStorage } from '../storage/StorageProvider'
import { SETTINGS_SECTIONS, settingsSection } from './sections'

// Settings, in parts. On the Mac the parts are a list down the left, like the
// protocol library's folders; on the phone the same list sits above the page
// as a row you can scroll sideways.

export function SettingsPage() {
  const { section } = useParams()
  const { storage, folder } = useStorage()
  const needsFolder = storage.role === 'master' && folder.state !== 'ready'
  const shown = settingsSection(section)
  // /settings on its own opens Storage while the folder needs attention, so
  // the warning in the sidebar leads straight to the fix.
  if (!shown) return <Navigate to={`/settings/${needsFolder ? 'storage' : 'appearance'}`} replace />

  return (
    <>
      <PageHead crumb="Settings" title={shown.label} tabTitle="Settings" />
      <div className="page wide">
        <div className="settings">
          <nav className="tree settings-nav" aria-label="Settings">
            {SETTINGS_SECTIONS.map((s) => (
              <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => `tree-item${isActive ? ' on' : ''}`} title={s.blurb}>
                <span className="grow">{s.label}</span>
                {s.id === 'storage' && needsFolder && <em className="warn-dot">!</em>}
              </NavLink>
            ))}
          </nav>
          <div className="settings-body">{shown.render()}</div>
        </div>
      </div>
    </>
  )
}
