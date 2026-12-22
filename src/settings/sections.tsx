import type { ReactNode } from 'react'
import { About } from './About'
import { PurgeProject } from '../projects/PurgeProject'
import { Appearance } from './Appearance'
import { ProtocolArchive } from './ProtocolArchive'
import { SecuritySettings } from './SecuritySettings'
import { StorageSettings } from './StorageSettings'
import { NotificationSettings } from '../notify/NotificationSettings'
import { PushServerSetup } from '../notify/PushServerSetup'
import { EditorSettings } from './EditorSettings'
import { EnzymeSettings } from './EnzymeSettings'
import { CalcRulesSettings } from './CalcRulesSettings'
import { NavSettings } from './NavSettings'
import { SequenceArchive } from './SequenceArchive'
import { WorkingHoursSettings } from './WorkingHoursSettings'
import { PlanSettings } from './PlanSettings'
import { TodoSettings } from './TodoSettings'
import { ShortcutSettings } from './ShortcutSettings'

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
  { id: 'sidebar', label: 'Sidebar', blurb: 'Which places show, their order, the phone bar', render: () => <NavSettings /> },
  { id: 'plan', label: 'Plan overview', blurb: 'Which view the first tab opens on', render: () => <PlanSettings /> },
  { id: 'todos', label: 'To-dos', blurb: 'How long a ticked-off to-do stays, and bookings that fall on a day off', render: () => <TodoSettings /> },
  { id: 'hours', label: 'Working hours', blurb: 'When you are in the lab, for planning', render: () => <WorkingHoursSettings /> },
  { id: 'storage', label: 'Storage', blurb: 'The lab book folder and sync', render: () => <StorageSettings /> },
  {
    id: 'notifications',
    label: 'Notifications',
    blurb: 'What this device tells you about',
    render: () => (
      <>
        <NotificationSettings />
        <PushServerSetup />
      </>
    ),
  },
  { id: 'editor', label: 'Protocol editor', blurb: '# commands, chained calculators, incubators, ladders', render: () => <EditorSettings /> },
  { id: 'calculations', label: 'Calculation rules', blurb: 'Melting temperature, primer design, digests, Gibson, gels', render: () => <CalcRulesSettings /> },
  { id: 'enzymes', label: 'Restriction enzymes', blurb: 'The enzymes a plasmid map offers', render: () => <EnzymeSettings /> },
  { id: 'shortcuts', label: 'Keyboard shortcuts', blurb: 'Option + Space for Search, tabs from the keyboard', render: () => <ShortcutSettings /> },
  { id: 'security', label: 'Security', blurb: 'Profile picture, password, two-factor, recovery codes', render: () => <SecuritySettings /> },
  { id: 'about', label: 'About', blurb: 'Which version of Axolotl this is', render: () => <About /> },
  {
    id: 'archive',
    label: 'Archive',
    blurb: 'Archived protocols, plasmids and primers; purging a project',
    render: () => (
      <>
        <ProtocolArchive />
        <SequenceArchive />
        <PurgeProject />
      </>
    ),
  },
]

/** Old addresses that still lead somewhere: Repositories became Archive in V2.0.2. */
const RENAMED: Record<string, string> = { repositories: 'archive' }

export const settingsSection = (id: string | undefined) => SETTINGS_SECTIONS.find((s) => s.id === (id && RENAMED[id] ? RENAMED[id] : id))
