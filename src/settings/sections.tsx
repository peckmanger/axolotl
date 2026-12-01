import type { ReactNode } from 'react'
import { PurgeProject } from '../projects/PurgeProject'
import { Appearance } from './Appearance'
import { ProtocolArchive } from './ProtocolArchive'
import { SecuritySettings } from './SecuritySettings'
import { StorageSettings } from './StorageSettings'

// The parts of Settings, in the order the side list shows them. A new part is
// one entry here: an id (it is the address, /settings/<id>), a name, one line
// saying what is in it, and what to show.

export interface SettingsSection {
  id: string
  label: string
  blurb: string
  render: () => ReactNode
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'appearance', label: 'Appearance', blurb: 'Theme and how numbers are written', render: () => <Appearance /> },
  { id: 'storage', label: 'Storage', blurb: 'The lab book folder and sync', render: () => <StorageSettings /> },
  {
    id: 'notifications',
    label: 'Notifications',
    blurb: 'What this device tells you about',
    render: () => (
      <section className="section">
        <h2 className="h2">Notifications</h2>
        <p className="muted">Timer alerts work while the app is open. Choosing which notifications this device sends arrives with the next update.</p>
      </section>
    ),
  },
  { id: 'security', label: 'Security', blurb: 'Account, two-factor and recovery codes', render: () => <SecuritySettings /> },
  {
    id: 'repositories',
    label: 'Repositories',
    blurb: 'Protocol archive, purging a project',
    render: () => (
      <>
        <ProtocolArchive />
        <PurgeProject />
      </>
    ),
  },
]

export const settingsSection = (id: string | undefined) => SETTINGS_SECTIONS.find((s) => s.id === id)
