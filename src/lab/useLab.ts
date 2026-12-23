import { useCallback, useEffect, useState } from 'react'
import { useOptionalStorage } from '../storage/StorageProvider'
import { LAB_STATE, LAB_WAITING, type Waiting } from '../storage/sync/labSync'
import type { LabState } from '../storage/sync/remote'

/**
 * What the server last said about you and your lab, kept so it is known
 * offline. Undefined while it is being read, null when there is nothing to
 * say: no labs on this server, or the demo.
 */
export function useLabState(): LabState | null | undefined {
  const storage = useOptionalStorage()
  const [state, setState] = useState<LabState | null | undefined>(storage?.lab ? undefined : null)
  useEffect(() => {
    if (!storage?.lab) return setState(null)
    let live = true
    const read = () => void storage.lab!.state().then((s) => live && setState(s ?? null))
    read()
    const stop = storage.cache.subscribeMeta((key) => key === LAB_STATE && read())
    return () => {
      live = false
      stop()
    }
  }, [storage])
  return state
}

const NOBODY: Waiting[] = []
/** For an admin: who asks to join a lab. Empty for everybody else. */
export function useWaiting(): Waiting[] {
  const storage = useOptionalStorage()
  const [waiting, setWaiting] = useState(NOBODY)
  useEffect(() => {
    if (!storage?.lab) return setWaiting(NOBODY)
    let live = true
    const read = () => void storage.cache.getMeta<Waiting[]>(LAB_WAITING).then((w) => live && setWaiting(w ?? NOBODY))
    read()
    const stop = storage.cache.subscribeMeta((key) => key === LAB_WAITING && read())
    return () => {
      live = false
      stop()
    }
  }, [storage])
  return waiting
}

/** The name to show for somebody, "Somebody" when they have not given one. */
export function useNameOf(): (id: string | undefined) => string {
  const people = useLabState()?.people
  return useCallback((id) => people?.find((p) => p.id === id)?.name?.trim() || 'Somebody', [people])
}

export const possessive = (name: string) => `${name}’${/s$/i.test(name) ? '' : 's'}`
