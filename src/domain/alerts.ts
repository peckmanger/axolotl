import { expiryAlerts, type Reagent, type ReagentLot } from './reagents'
import type { CultureLine, CultureLog } from './cultures'
import { careWeek } from './cultureCare'
import type { Task } from './tasks'
import type { Sample } from './samples'
import type { WorkingHours } from './workingHours'

// V2.9.0: the alert area above the sync line. One short list of what the app
// noticed and you have not: things running out, things overdue, things it
// could not save. Every line goes somewhere, and nothing appears twice.

export type AlertLevel = 'bad' | 'warn' | 'note'

export interface Alert {
  id: string
  level: AlertLevel
  /** One line, as short as it can be and still mean something. */
  text: string
  /** Where tapping it goes. */
  to: string
}

export interface AlertInput {
  today: string
  reagents: Reagent[]
  lots: ReagentLot[]
  lines: CultureLine[]
  logs: CultureLog[]
  tasks: Task[]
  /** Your tubes (V2.14.0): the ones with nowhere to go need you. */
  samples?: Sample[]
  hours?: WorkingHours
  /** Problems the app already knows about by itself. */
  sync?: { error?: boolean; offline?: boolean; pending?: number }
  folderMissing?: boolean
  /** Records the folder refused, held deletions and the like. */
  held?: number
  /** A backup is overdue (V2.30.0), with the reason to show. */
  backup?: { due: boolean; why: string }
  now?: Date
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function alertsFor(input: AlertInput): Alert[] {
  const { today, reagents, lots, lines, logs, tasks } = input
  const out: Alert[] = []

  // Things the app could not do. These come first: nothing else matters if a
  // change never left the device.
  if (input.folderMissing) out.push({ id: 'folder', level: 'bad', text: 'Lab book folder not connected', to: '/settings/storage' })
  if (input.held) out.push({ id: 'held', level: 'bad', text: `${plural(input.held, 'file')} waiting on your answer`, to: '/settings/storage' })
  if (input.sync?.error) out.push({ id: 'sync', level: 'bad', text: 'Sync problem · changes are safe on this device', to: '/settings/storage' })
  else if (input.sync?.offline && input.sync.pending) out.push({ id: 'offline', level: 'note', text: `Offline · ${plural(input.sync.pending, 'change')} waiting`, to: '/settings/storage' })

  // Cultures that needed something before today.
  const care = careWeek(lines, logs, today, input.now ?? new Date(), 1, input.hours)
  const overdueCare = care.filter((c) => c.overdueSince)
  if (overdueCare.length) {
    const first = overdueCare[0]
    out.push({
      id: 'cultures',
      level: 'warn',
      text: overdueCare.length === 1 ? `${first.lineName} · ${first.kind} overdue` : `${plural(overdueCare.length, 'culture')} overdue`,
      to: '/cultures',
    })
  }

  // Lots gone off, or going off soon.
  const expiry = expiryAlerts(reagents, lots, today)
  const expired = expiry.filter((e) => e.expiry.level === 'expired')
  const soon = expiry.filter((e) => e.expiry.level === 'soon')
  if (expired.length) out.push({ id: 'expired', level: 'warn', text: `${plural(expired.length, 'lot')} past its date`, to: '/reagents' })
  if (soon.length) out.push({ id: 'expiring', level: 'note', text: `${plural(soon.length, 'lot')} expiring soon`, to: '/reagents' })

  // Tubes a run made that have not been given a box yet (V2.14.0). They
  // exist and they have numbers, but nobody could find them.
  const homeless = (input.samples ?? []).filter((s) => !s.deleted_at && (!s.box_id || !s.position))
  if (homeless.length) out.push({ id: 'unplaced', level: 'warn', text: `${plural(homeless.length, 'sample')} with no place yet`, to: '/samples?place=1' })

  // No backup for a month, or a heavy spell since the last one.
  if (input.backup?.due) out.push({ id: 'backup', level: 'note', text: 'Backup due · everything as one zip', to: '/settings/backup' })

  // To-dos whose day has gone.
  const late = tasks.filter((t) => !t.done && !t.deleted_at && t.due && t.due < today)
  if (late.length) out.push({ id: 'todos', level: 'warn', text: `${plural(late.length, 'to-do')} overdue`, to: '/todos' })

  return out
}

export const worstLevel = (alerts: Alert[]): AlertLevel | null =>
  alerts.some((a) => a.level === 'bad') ? 'bad' : alerts.some((a) => a.level === 'warn') ? 'warn' : alerts.length ? 'note' : null
