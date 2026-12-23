import { useEffect, useMemo, useState } from 'react'
import { useLabState } from '../lab/useLab'
import { defaultAvatar, validAvatar, type Avatar } from '../domain/avatars'
import { useOptionalStorage } from '../storage/StorageProvider'
import type { ShareState } from '../storage/sync/remote'
import { SHARE_STATE } from '../storage/sync/shareSync'

/**
 * What the server last said about sharing, kept so it is known offline.
 * Undefined while it is being read or before the first answer, null when this
 * server cannot share (the demo).
 */
export function useShareState(): ShareState | null | undefined {
  const storage = useOptionalStorage()
  const [state, setState] = useState<ShareState | null | undefined>(storage?.shares ? undefined : null)
  useEffect(() => {
    if (!storage?.shares) return setState(null)
    let live = true
    const read = () => void storage.shares!.state().then((s) => live && setState(s))
    read()
    const stop = storage.cache.subscribeMeta((key) => key === SHARE_STATE && read())
    return () => {
      live = false
      stop()
    }
  }, [storage])
  return state
}

export interface Someone {
  id: string
  name: string
  avatar: Avatar
}

/** Everybody signed up, by id, with a name and a picture to show. */
export function usePeople(): { others: Someone[]; person: (id: string) => Someone } {
  const state = useLabState()
  return useMemo(() => {
    const all = new Map((state?.people ?? []).map((p) => [p.id, { id: p.id, name: p.name?.trim() || 'No name yet', avatar: validAvatar(p.avatar) ? p.avatar : defaultAvatar(p.id) }]))
    return {
      others: [...all.values()].filter((p) => p.id !== state?.me),
      person: (id) => all.get(id) ?? { id, name: 'Somebody', avatar: defaultAvatar(id) },
    }
  }, [state])
}
