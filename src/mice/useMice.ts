import { useMemo } from 'react'
import { toCage, toMouse, toMouseEvent, type Cage, type Mouse, type MouseEvent } from '../domain/mice'
import { useOptionalRecords } from '../storage/StorageProvider'

/**
 * The colony. Closed cages are left out; mice are not, because a mouse that
 * has left still holds its number and its history. Pages filter with
 * `isHere`.
 */
export function useMouseHouse(): { cages: Cage[]; mice: Mouse[] } {
  const c = useOptionalRecords('mouse_cages')
  const m = useOptionalRecords('mice')
  const cages = useMemo(() => c.map((x) => toCage(x.data)).filter((x) => !x.deleted_at && !x.closed_on), [c])
  const mice = useMemo(() => m.map((x) => toMouse(x.data)), [m])
  return { cages, mice }
}

/** Every cage, closed ones too: a mouse's history points at them. */
export function useAllCages(): Cage[] {
  const c = useOptionalRecords('mouse_cages')
  return useMemo(() => c.map((x) => toCage(x.data)), [c])
}

export function useMouseEvents(): MouseEvent[] {
  const rows = useOptionalRecords('mouse_events')
  return useMemo(() => rows.map((r) => toMouseEvent(r.data)), [rows])
}
