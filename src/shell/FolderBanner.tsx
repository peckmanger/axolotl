import { useState } from 'react'
import { useStorage } from '../storage/StorageProvider'

/** On the Mac, a black strip across the top whenever the master folder needs attention. */
export function FolderBanner() {
  const { storage, folder } = useStorage()
  const [busy, setBusy] = useState(false)
  if (storage.role !== 'master' || folder.state === 'ready') return null

  const run = (fn: () => Promise<unknown>) => async () => {
    setBusy(true)
    try {
      await fn()
      await storage.onFolderConnected()
    } finally {
      setBusy(false)
    }
  }

  if (folder.state === 'needs_permission')
    return (
      <div className="banner signal" role="status">
        <span>Allow access to “{folder.name}” again to keep your lab book in sync</span>
        <button className="btn dark" disabled={busy} onClick={run(() => storage.folder.regrant())}>
          Allow access
        </button>
      </div>
    )
  if (folder.state === 'missing')
    return (
      <div className="banner signal" role="status">
        <span>Can’t find the folder “{folder.name}”. It may have moved</span>
        <button className="btn dark" disabled={busy} onClick={run(() => storage.folder.connect())}>
          Find folder
        </button>
      </div>
    )
  if (folder.state === 'not_connected')
    return (
      <div className="banner" role="status">
        <span>Choose the folder that holds your lab book</span>
        <button className="btn primary" disabled={busy} onClick={run(() => storage.folder.connect())}>
          Choose folder
        </button>
      </div>
    )
  if (folder.state === 'mismatch')
    return (
      <div className="banner signal" role="alert">
        <span>
          “{folder.name}” {folder.foundId ? 'is a different lab book folder' : 'is not your lab book folder'}. Use it anyway?
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn dark" disabled={busy} onClick={run(() => storage.folder.confirmPicked())}>
            Use this folder
          </button>
          <button className="btn" disabled={busy} onClick={() => void storage.folder.cancelPicked()}>
            Cancel
          </button>
        </span>
      </div>
    )
  return null
}
