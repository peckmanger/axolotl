import { useMemo } from 'react'
import { toLine, toLog } from '../domain/cultures'
import { useRecords } from '../storage/StorageProvider'

/** Every culture line and log entry still in use. */
export function useCultures() {
  const lineRecords = useRecords('culture_lines')
  const logRecords = useRecords('culture_log')
  const lines = useMemo(() => lineRecords.map((r) => toLine(r.data)).filter((l) => !l.deleted_at), [lineRecords])
  const logs = useMemo(() => logRecords.map((r) => toLog(r.data)).filter((l) => !l.deleted_at), [logRecords])
  return { lines, logs }
}
