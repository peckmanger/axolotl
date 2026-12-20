import { useEffect, useState } from 'react'
import type { HeldDeletes } from '../storage/folderMirror'
import { useStorage } from '../storage/StorageProvider'

/** On the Mac, a black strip across the top whenever the master folder needs attention. */
export function FolderBanner() {
  const { storage, folder } = useStorage()
  const [busy, setBusy] = useState(false)
  const [held, setHeld] = useState<HeldDeletes | null>(storage.held)
  useEffect(() => storage.onHeld(setHeld), [storage])

  // The demo site: a quiet line saying that nothing here is saved (V2.7.0).
  if (storage.readOnly) {
    return (
      <div className="banner demo" role="status">
        <span>Axolotl demo · a real lab’s worth of made-up data. Look around; nothing you do is saved</span>
        <a className="btn" href="https://github.com/peckmanger/axolotl" target="_blank" rel="noreferrer">
          About Axolotl
        </a>
      </div>
    )
  }

  // This browser would not give the app its own storage, so everything is
  // kept in the tab and goes when it closes (V2.13.1).
  if (!storage.persistent) {
    return (
      <div className="banner signal" role="alert">
        <span>This browser is not letting Axolotl store anything on the device, so nothing you do here is kept. Private browsing usually does it.</span>
      </div>
    )
  }

  if (storage.role === 'master' && held) {
    const n = held.items.length
    const answer = (choice: 'apply' | 'undo') => async () => {
      setBusy(true)
      try {
        await storage.resolveHeld(choice)
      } finally {
        setBusy(false)
      }
    }
    return (
      <div className="banner signal" role="alert">
        <span>
          {held.source === 'server'
            ? `Another device asked to remove ${n} files from your folder. Nothing is removed until you say so`
            : `${n} files disappeared from your folder at once. They are still everywhere else until you say so`}
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button className="btn dark" disabled={busy} onClick={answer('undo')}>
            {held.source === 'server' ? 'Keep them' : 'Put them back'}
          </button>
          <button className="btn" disabled={busy} onClick={answer('apply')}>
            {held.source === 'server' ? `Remove ${n} files` : `Delete ${n} everywhere`}
          </button>
        </span>
      </div>
    )
  }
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
