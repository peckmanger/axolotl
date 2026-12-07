import { useEffect, useMemo, useRef, useState } from 'react'
import { eventRow, toEvent } from '../domain/calendar'
import { sameReminder, splitEventId, splitReminderEvent } from '../domain/cultureCare'
import { logOf, toLine, toLog } from '../domain/cultures'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { useWorkingHours } from '../lib/workingHoursStore'

// Keeps each culture's split reminder on the calendar in step with its
// counts: set three hours before it reaches its maximum, moved when a count
// or a split changes that, and taken off when the line is frozen, discarded
// or has no maximum any more. Mounted once in the shell; draws nothing.
//
// The entry's id comes from the line's id, so the Mac and the phone working
// this out at the same time write the same entry, not two.

/** How often the reminders are looked at again while the app stays open. */
const RECHECK_MS = 15 * 60_000

export function CultureReminders() {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('calendar_events')
  const lineRecords = useRecords('culture_lines', { includeDeleted: true })
  const logRecords = useRecords('culture_log')
  const eventRecords = useRecords('calendar_events', { includeDeleted: true })
  const writing = useRef(new Set<string>())
  const tick = useTick(RECHECK_MS)
  const hours = useWorkingHours()

  const lines = useMemo(() => lineRecords.map((r) => toLine(r.data)), [lineRecords])
  const logs = useMemo(() => logRecords.map((r) => toLog(r.data)).filter((l) => !l.deleted_at), [logRecords])

  useEffect(() => {
    if (!canWrite || !lines.length) return
    const now = new Date()
    const events = new Map(eventRecords.map((r) => [r.id, toEvent(r.data)]))
    for (const line of lines) {
      const id = splitEventId(line.id)
      if (writing.current.has(id)) continue
      const have = events.get(id)
      const want = line.deleted_at ? null : splitReminderEvent(line, logOf(line.id, logs), now, hours)
      let next = null
      if (want && !(have && sameReminder(have, want))) next = want
      else if (!want && have && !have.deleted_at) next = { ...have, deleted_at: now.toISOString() }
      if (!next) continue
      writing.current.add(id)
      void storage
        .save('calendar_events', eventRow(next))
        .catch(() => undefined)
        .finally(() => writing.current.delete(id))
    }
  }, [canWrite, lines, logs, eventRecords, storage, tick, hours])

  return null
}

function useTick(ms: number) {
  const [n, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setN((x) => x + 1), ms)
    return () => clearInterval(t)
  }, [ms, setN])
  return n
}
