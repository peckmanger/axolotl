import type { ReactNode } from 'react'
import { About } from './About'
import { LabSettings } from '../lab/LabSettings'
import { AdminSettings } from '../lab/AdminSettings'
import { PurgeProject } from '../projects/PurgeProject'
import { Appearance } from './Appearance'
import { ProtocolArchive } from './ProtocolArchive'
import { ArchiveScreen } from './ArchiveScreen'
import { BackupSettings } from './BackupSettings'
import { SecuritySettings } from './SecuritySettings'
import { StorageSettings } from './StorageSettings'
import { NotificationSettings } from '../notify/NotificationSettings'
import { PushServerSetup } from '../notify/PushServerSetup'
import { EditorSettings } from './EditorSettings'
import { EnzymeSettings } from './EnzymeSettings'
import { ParasiteSettings } from './ParasiteSettings'
import { MouseSettings } from './MouseSettings'
import { CalcRulesSettings } from './CalcRulesSettings'
import { NavSettings } from './NavSettings'
import { WorkingHoursSettings } from './WorkingHoursSettings'
import { PlanSettings } from './PlanSettings'
import { PrepSettings } from './PrepSettings'
import { TodoSettings } from './TodoSettings'
import { ShortcutSettings } from './ShortcutSettings'
import { PaperSettings } from './PaperSettings'
import { InstrumentsSettings } from '../instruments/InstrumentsPage'

// The parts of Settings, in the order the side list shows them. A new part is
// one entry here: an id (it is the address, /settings/<id>), a name, one line
// saying what is in it, and what to show.

export interface SettingsSection {
  id: string
  label: string
  blurb: string
  /** Listed for admins only (V2.32.0). The database does the actual guarding. */
  adminOnly?: boolean
  render: () => ReactNode
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'lab', label: 'You and your lab', blurb: 'Your name, who is in your lab, what you share with it', render: () => <LabSettings /> },
  { id: 'admin', label: 'Admin', blurb: 'People, labs and invitations', render: () => <AdminSettings />, adminOnly: true },
  { id: 'appearance', label: 'Appearance', blurb: 'Theme and how numbers are written', render: () => <Appearance /> },
  { id: 'sidebar', label: 'Sidebar', blurb: 'Which places show, their order, the phone bar', render: () => <NavSettings /> },
  { id: 'plan', label: 'Plan overview', blurb: 'Which view the first tab opens on', render: () => <PlanSettings /> },
  { id: 'prep', label: 'Prep-ahead', blurb: 'What to make, order and book before a planned day', render: () => <PrepSettings /> },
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
  { id: 'mice', label: 'Mouse House', blurb: 'Mice per cage, marking scheme, which warnings show', render: () => <MouseSettings /> },
  { id: 'parasites', label: 'Parasite lines', blurb: 'Replication time and the stages of each line', render: () => <ParasiteSettings /> },
  { id: 'papers', label: 'Papers', blurb: 'Table columns, views, labels for annotations, citation style, online lookup', render: () => <PaperSettings /> },
  { id: 'instruments', label: 'Instruments', blurb: 'The machines in the lab, where they stand and when service is due', render: () => <InstrumentsSettings /> },
  { id: 'enzymes', label: 'Restriction enzymes', blurb: 'The enzymes a plasmid map offers', render: () => <EnzymeSettings /> },
  { id: 'shortcuts', label: 'Keyboard shortcuts', blurb: 'Option + Space for Search, tabs from the keyboard', render: () => <ShortcutSettings /> },
  { id: 'backup', label: 'Backup and security', blurb: 'The whole account as one zip, restoring it, and what the cloud holds', render: () => <BackupSettings /> },
  { id: 'security', label: 'Security', blurb: 'Profile picture, password, two-factor, recovery codes', render: () => <SecuritySettings /> },
  { id: 'about', label: 'About', blurb: 'Which version of Axolotl this is', render: () => <About /> },
  {
    id: 'archive',
    label: 'Archive',
    blurb: 'Everything archived or deleted, by kind; purging a project',
    render: () => (
      <>
        <ProtocolArchive />
        <ArchiveScreen />
        <PurgeProject />
      </>
    ),
  },
]

/** Old addresses that still lead somewhere: Repositories became Archive in V2.0.2. */
const RENAMED: Record<string, string> = { repositories: 'archive' }

export const settingsSection = (id: string | undefined) => SETTINGS_SECTIONS.find((s) => s.id === (id && RENAMED[id] ? RENAMED[id] : id))
