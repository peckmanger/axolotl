import { useMemo } from 'react'
import { toLot, toReagent, type Reagent, type ReagentLot } from '../domain/reagents'
import { useOptionalRecords } from '../storage/StorageProvider'

/**
 * Your reagents and the lab's, with their lots, without retired ones. Kept apart from the
 * pages so the protocol builder, runs, Today and the calculator can read the
 * shelf without importing a page (and it is empty, not an error, where there
 * is no storage, as in a calculator test).
 */
export function useReagents(): { reagents: Reagent[]; lots: ReagentLot[] } {
  const r = useOptionalRecords('reagents', { lab: true })
  const l = useOptionalRecords('reagent_lots', { lab: true })
  const reagents = useMemo(() => r.map((x) => toReagent(x.data)).filter((x) => !x.deleted_at), [r])
  const lots = useMemo(() => l.map((x) => toLot(x.data)).filter((x) => !x.deleted_at), [l])
  return { reagents, lots }
}
