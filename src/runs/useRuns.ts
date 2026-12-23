import { useMemo } from 'react'
import { replay, toEntry, toRun, type Entry, type Run, type RunState } from '../domain/runs'
import { useRecords } from '../storage/StorageProvider'

export interface RunView {
  run: Run
  entries: Entry[]
  state: RunState
}

/** Every run on this device with its entries replayed, newest first. `shared` adds those of experiments others share with you. */
export function useRuns(shared = false): RunView[] {
  const runs = useRecords('runs', { shared })
  const entries = useRecords('run_entries', { shared })
  return useMemo(() => {
    const by = new Map<string, Entry[]>()
    for (const r of entries) {
      const e = toEntry(r.data)
      by.set(e.run_id, [...(by.get(e.run_id) ?? []), e])
    }
    return runs
      .map((r) => toRun(r.data))
      .map((run) => {
        const list = by.get(run.id) ?? []
        return { run, entries: list, state: replay(list) }
      })
      .sort((a, b) => b.run.started_at.localeCompare(a.run.started_at))
  }, [runs, entries])
}
