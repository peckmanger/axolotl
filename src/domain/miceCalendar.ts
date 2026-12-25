import type { CalendarEvent } from './calendar'
import { showMouse, type Mouse, type MouseRules } from './mice'
import { bleedDue, bleedEveryOf, endpointState, readingsOf, type MouseReading } from './miceWatch'

// The mouse's own calendar (V2.M2.0): the next tail bleed, and a word about
// the endpoint when it is close.
//
// A mouse has a calendar only while an experiment is running on it, which is
// decided by MouseReminders; this file only says what the entry should read.
// The entry's id is made from the mouse's id the same way a culture's split
// reminder is, so two devices working it out write one entry, not two.

/** The calendar entry id for a mouse's bleed, derived from the mouse's own id. */
export function mouseEventId(mouseId: string): string {
  const hex = mouseId.replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex)) return mouseId
  const tail = (BigInt(`0x${hex.slice(20)}`) ^ 0x3b100dca6e5n).toString(16).padStart(12, '0')
  const h = hex.slice(0, 20) + tail
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * What the bleed entry for a mouse should say, or null when there should be
 * none (no day 0 and no bleed yet, or the mouse has left).
 */
export function bleedReminderEvent(mouse: Mouse, readings: MouseReading[], rules: MouseRules, experimentName: string, now: Date): CalendarEvent | null {
  const due = bleedDue(mouse, readings, rules, now.toISOString().slice(0, 10))
  if (!due) return null
  const mine = readingsOf(readings, mouse.id)
  const end = endpointState(mouse, mine, rules, now)
  const notes = [
    `Tail bleed for ${showMouse(mouse.number)}${mouse.lab_no ? ` (${mouse.lab_no})` : ''}, every ${bleedEveryOf(mouse, rules)} days.`,
    due.from === 'infection' ? 'Counted from the day it was infected.' : '',
    end.state === 'over' ? `It is at ${end.value?.toFixed(2)} %, at or above the endpoint of ${end.endpoint} %.` : '',
    end.state === 'near' ? `At this rate it reaches the endpoint of ${end.endpoint} % within a day.` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    id: mouseEventId(mouse.id),
    project_id: null,
    experiment_ref: mouse.experiment_ref,
    kind: 'experiment',
    title: `Bleed ${showMouse(mouse.number)}${mouse.study_group ? ` · ${mouse.study_group}` : ''}`,
    day: due.day,
    time: null,
    minutes: 15,
    rrule: null,
    exdates: [],
    notes: `${notes}${experimentName ? ` For ${experimentName}.` : ''}`,
    deleted_at: null,
  }
}

/** Does the stored entry already say what it should? Compared on what the person sees. */
export const sameMouseReminder = (have: CalendarEvent, want: CalendarEvent) =>
  !have.deleted_at && have.day === want.day && have.title === want.title && have.notes === want.notes && have.kind === want.kind && have.time === want.time
