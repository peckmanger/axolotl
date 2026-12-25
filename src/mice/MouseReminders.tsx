import { useEffect, useMemo, useRef } from 'react'
import { eventRow, toEvent } from '../domain/calendar'
import { toMouse } from '../domain/mice'
import { bleedReminderEvent, mouseEventId, sameMouseReminder } from '../domain/miceCalendar'
import { toReading } from '../domain/miceWatch'
import { toExperiment } from '../domain/projects'
import { useMouseRules } from '../lib/mouseStore'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'

// Keeps each mouse's next tail bleed on the calendar while its experiment is
// running, and takes it off again when the experiment finishes or the mouse
// leaves the colony (V2.M2.0). Mounted once in the shell; draws nothing.
//
// A mouse only has a calendar while it is being studied — that was the point
// of the rule — so the entry exists for exactly as long as the experiment it
// belongs to is running. The entry's id comes from the mouse's id, so the Mac
// and the phone working this out at the same time write the same entry.

export function MouseReminders() {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('calendar_events')
  const mouseRecords = useRecords('mice', { includeDeleted: true })
  const readingRecords = useRecords('mouse_readings')
  const experimentRecords = useRecords('experiments')
  const eventRecords = useRecords('calendar_events', { includeDeleted: true })
  const rules = useMouseRules()
  const writing = useRef(new Set<string>())

  const mice = useMemo(() => mouseRecords.map((r) => toMouse(r.data)), [mouseRecords])
  const readings = useMemo(() => readingRecords.map((r) => toReading(r.data)), [readingRecords])
  const running = useMemo(
    () => new Map(experimentRecords.map((r) => toExperiment(r.data)).filter((x) => !x.deleted_at && x.status === 'running').map((x) => [x.id, x.name])),
    [experimentRecords],
  )

  useEffect(() => {
    if (!canWrite || !mice.length) return
    const now = new Date()
    const events = new Map(eventRecords.map((r) => [r.id, toEvent(r.data)]))
    for (const mouse of mice) {
      const id = mouseEventId(mouse.id)
      if (writing.current.has(id)) continue
      const have = events.get(id)
      const want = mouse.experiment_ref && running.has(mouse.experiment_ref) ? bleedReminderEvent(mouse, readings, rules, running.get(mouse.experiment_ref)!, now) : null
      let next = null
      if (want && !(have && sameMouseReminder(have, want))) next = want
      else if (!want && have && !have.deleted_at) next = { ...have, deleted_at: now.toISOString() }
      if (!next) continue
      writing.current.add(id)
      void storage
        .save('calendar_events', eventRow(next))
        .catch(() => undefined)
        .finally(() => writing.current.delete(id))
    }
  }, [canWrite, mice, readings, running, eventRecords, rules, storage])

  return null
}
