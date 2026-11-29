import { useEffect, useState } from 'react'
import { useStorage } from '../storage/StorageProvider'

function ago(iso: string | null, now: number) {
  if (!iso) return 'never'
  const s = Math.round((now - Date.parse(iso)) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  return `${Math.round(s / 3600)} h ago`
}

export function SyncLine() {
  const { sync, online } = useStorage()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  if (!online || sync.state === 'offline')
    return <span className="tag idle">Offline · {sync.pending ? `${sync.pending} waiting` : 'works offline'}</span>
  if (sync.state === 'syncing') return <span className="tag live">Syncing…</span>
  if (sync.state === 'error') return <span className="tag warn">Sync problem</span>
  return (
    <span className="tag ok">
      Synced {ago(sync.lastSyncedAt, now)}
      {sync.pending ? ` · ${sync.pending} waiting` : ''}
    </span>
  )
}
