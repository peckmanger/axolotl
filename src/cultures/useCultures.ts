import { useMemo } from 'react'
import { toLine, toLog } from '../domain/cultures'
import { useRecords } from '../storage/StorageProvider'

/**
 * Every culture line and log entry still in use. Yours only, so Today and the
 * reminders ask you to split what you look after; `lab` adds the lab's.
 */
export function useCultures(lab = false) {
  const lineRecords = useRecords('culture_lines', { lab })
  const logRecords = useRecords('culture_log', { lab })
  const lines = useMemo(() => lineRecords.map((r) => toLine(r.data)).filter((l) => !l.deleted_at), [lineRecords])
  const logs = useMemo(() => logRecords.map((r) => toLog(r.data)).filter((l) => !l.deleted_at), [logRecords])
  return { lines, logs }
}
