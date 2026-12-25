import { expiryAlerts, type Reagent, type ReagentLot } from './reagents'
import type { CultureLine, CultureLog } from './cultures'
import { careWeek } from './cultureCare'
import type { Task } from './tasks'
import type { Sample } from './samples'
import { showCage, showMouse, type Cage, type Mouse } from './mice'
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
  /**
   * What the line is about, one key per thing (V2.30.1). Clearing a line
   * clears these keys, so it stays away until something new joins it.
   */
  about: string[]
  /** About the app's own state, not a thing: cleared only until it recovers or the app reopens. */
  passing?: boolean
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
  /** The Mouse House (V2.M1.0): cages that hold one mouse, if that warning is on. */
  lonely?: { cage: Cage; mouse: Mouse }[]
  /** Mice at or above the endpoint, and mice whose tail bleed is overdue (V2.M2.0). */
  atEndpoint?: { mouse: Mouse; value: number; endpoint: number }[]
  bleedOverdue?: { mouse: Mouse; days: number }[]
  hours?: WorkingHours
  /** Problems the app already knows about by itself. */
  sync?: { error?: boolean; offline?: boolean; pending?: number }
  folderMissing?: boolean
  /** Records the folder refused, held deletions and the like. */
  held?: number
  /** A backup is overdue (V2.30.0), with the reason to show. */
  backup?: { due: boolean; why: string; about: string }
  /** For an admin: the people who ask to join a lab. */
  waiting?: { id: string; lab: string }[]
  /** Shares that wait for your answer (V2.34.0). */
  offers?: { id: string; text: string }[]
  /** Experiments somebody asks you to witness (V2.35.0). */
  witness?: { id: string; text: string }[]
  now?: Date
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function alertsFor(input: AlertInput): Alert[] {
  const { today, reagents, lots, lines, logs, tasks } = input
  const out: Alert[] = []

  // Things the app could not do. These come first: nothing else matters if a
  // change never left the device.
  if (input.folderMissing) out.push({ id: 'folder', level: 'bad', text: 'Lab book folder not connected', to: '/settings/storage', about: ['folder'], passing: true })
  if (input.held) out.push({ id: 'held', level: 'bad', text: `${plural(input.held, 'file')} waiting on your answer`, to: '/settings/storage', about: [`held:${input.held}`], passing: true })
  if (input.sync?.error) out.push({ id: 'sync', level: 'bad', text: 'Sync problem · changes are safe on this device', to: '/settings/storage', about: ['sync'], passing: true })
  else if (input.sync?.offline && input.sync.pending) out.push({ id: 'offline', level: 'note', text: `Offline · ${plural(input.sync.pending, 'change')} waiting`, to: '/settings/storage', about: ['offline'], passing: true })

  const waiting = input.waiting ?? []
  if (waiting.length) out.push({ id: 'waiting', level: 'warn', text: waiting.length === 1 ? '1 person waits for a lab' : `${waiting.length} people wait for a lab`, to: '/settings/admin', about: waiting.map((w) => `waiting:${w.id}:${w.lab}`) })

  const offers = input.offers ?? []
  if (offers.length) out.push({ id: 'offers', level: 'warn', text: offers.length === 1 ? offers[0].text : `${offers.length} things offered to you`, to: '/shared', about: offers.map((o) => `offer:${o.id}`) })

  for (const w of input.witness ?? []) out.push({ id: `witness-${w.id}`, level: 'warn', text: w.text, to: `/witness/${w.id}`, about: [`witness:${w.id}`] })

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
      about: overdueCare.map((c) => `culture:${c.lineId}:${c.kind}:${c.overdueSince}`),
    })
  }

  // Lots gone off, or going off soon.
  const expiry = expiryAlerts(reagents, lots, today)
  const expired = expiry.filter((e) => e.expiry.level === 'expired')
  const soon = expiry.filter((e) => e.expiry.level === 'soon')
  if (expired.length) out.push({ id: 'expired', level: 'warn', text: `${plural(expired.length, 'lot')} past its date`, to: '/reagents', about: expired.map((e) => `expired:${e.lot.id}:${e.lot.expires_on}`) })
  if (soon.length) out.push({ id: 'expiring', level: 'note', text: `${plural(soon.length, 'lot')} expiring soon`, to: '/reagents', about: soon.map((e) => `expiring:${e.lot.id}:${e.lot.expires_on}`) })

  // Tubes a run made that have not been given a box yet (V2.14.0). They
  // exist and they have numbers, but nobody could find them.
  for (const { cage, mouse } of input.lonely ?? [])
    out.push({ id: `alone-${cage.id}`, level: 'warn', text: `${showCage(cage.number)} has only one mouse in it`, to: `/mice?cage=${cage.id}`, about: [`alone:${mouse.id}`] })

  // A mouse at its endpoint is the one line here that is about an animal's
  // welfare, so it comes before the housekeeping.
  for (const { mouse, value, endpoint } of input.atEndpoint ?? [])
    out.push({
      id: `endpoint-${mouse.id}`,
      level: 'warn',
      text: `${showMouse(mouse.number)} is at ${value >= 10 ? value.toFixed(1) : value.toFixed(2)} %, its endpoint is ${endpoint} %`,
      to: `/mice/${mouse.id}`,
      about: [`endpoint:${mouse.id}`],
    })
  for (const { mouse, days } of input.bleedOverdue ?? [])
    out.push({
      id: `bleed-${mouse.id}`,
      level: 'note',
      text: `${showMouse(mouse.number)} was due a tail bleed ${days === 1 ? 'yesterday' : `${days} days ago`}`,
      to: `/mice/${mouse.id}`,
      about: [`bleed:${mouse.id}:${days}`],
    })

  const homeless = (input.samples ?? []).filter((s) => !s.deleted_at && (!s.box_id || !s.position))
  if (homeless.length) out.push({ id: 'unplaced', level: 'warn', text: `${plural(homeless.length, 'sample')} with no place yet`, to: '/samples?place=1', about: homeless.map((s) => `unplaced:${s.id}`) })

  // No backup for a month, or a heavy spell since the last one.
  if (input.backup?.due) out.push({ id: 'backup', level: 'note', text: 'Backup due · everything as one zip', to: '/settings/backup', about: [input.backup.about] })

  // To-dos whose day has gone.
  const late = tasks.filter((t) => !t.done && !t.deleted_at && t.due && t.due < today)
  if (late.length) out.push({ id: 'todos', level: 'warn', text: `${plural(late.length, 'to-do')} overdue`, to: '/todos', about: late.map((t) => `todo:${t.id}:${t.due}`) })

  return out
}

export const worstLevel = (alerts: Alert[]): AlertLevel | null =>
  alerts.some((a) => a.level === 'bad') ? 'bad' : alerts.some((a) => a.level === 'warn') ? 'warn' : alerts.length ? 'note' : null

/** The lines still worth showing: anything with at least one thing in it you have not cleared. */
export const withoutCleared = (alerts: Alert[], cleared: ReadonlySet<string>): Alert[] => alerts.filter((a) => a.about.some((k) => !cleared.has(k)))
