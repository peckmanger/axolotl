import { useMemo } from 'react'
import { toEvent, type CalendarEvent } from '../domain/calendar'
import { useRecords } from '../storage/StorageProvider'
import { useCalendarsOff } from './calendarOverlay'
import { usePeople, useShareState, type Someone } from './useShares'

export interface OthersEvent extends CalendarEvent {
  by: { name: string; colour: string }
}

/** The calendars others share with you, and the entries of the ones that are switched on. */
export function useOthersEvents(): { people: (Someone & { on: boolean })[]; events: OthersEvent[] } {
  const state = useShareState()
  const { person } = usePeople()
  const off = useCalendarsOff()
  const records = useRecords('calendar_events', { shared: true })
  return useMemo(() => {
    const people = (state?.with_me ?? []).filter((s) => s.kind === 'calendar' && s.state === 'accepted').map((s) => ({ ...person(s.person), on: !off.has(s.person) }))
    const on = new Map(people.filter((p) => p.on).map((p) => [p.id, { name: p.name, colour: p.avatar.colour }]))
    return { people, events: records.flatMap((r) => (r.owner && on.has(r.owner) ? [{ ...toEvent(r.data), by: on.get(r.owner)! }] : [])) }
  }, [state, person, off, records])
}
