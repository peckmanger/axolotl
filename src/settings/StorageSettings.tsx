import { COMPUTER, PLATFORM } from '../lib/platform'
import { useEffect, useState } from 'react'
import { useStorage } from '../storage/StorageProvider'
import { OFFLOAD_AFTER_DAYS } from '../storage/offload'
import type { FolderStatus } from '../storage/folder/folderStore'
import type { OutboxItem } from '../storage/cache'

function folderText(s: FolderStatus): {
  tag: string
  cls: string
  text: string
} {
  switch (s.state) {
    case 'ready':
      return { tag: 'Connected', cls: 'ok', text: s.name }
    case 'needs_permission':
      return {
        tag: 'Needs permission',
        cls: 'warn',
        text: `${s.name}: the browser needs you to allow access again.`,
      }
    case 'missing':
      return {
        tag: 'Not found',
        cls: 'warn',
        text: `${s.name} was moved, renamed or deleted. Choose it again.`,
      }
    case 'mismatch':
      return {
        tag: 'Check folder',
        cls: 'warn',
        text: `${s.name} is not the folder this ${COMPUTER} was using.`,
      }
    case 'not_connected':
      return {
        tag: 'Not connected',
        cls: 'warn',
        text: `No folder chosen yet. Pick ${PLATFORM.suggestedFolder}.`,
      }
    case 'unsupported':
      return {
        tag: 'Run-time view',
        cls: 'idle',
        text: `This device shows what your ${COMPUTER} publishes and logs runs. Folder access needs Chrome or Edge on a Mac or Windows PC.`,
      }
  }
}

/** Where this device keeps the lab book, and how it syncs. */
export function StorageSettings() {
  const { storage, folder, sync, online } = useStorage()
  const [failed, setFailed] = useState<OutboxItem[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = (fn: () => Promise<unknown>) => async () => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void storage.cache.failed().then(setFailed)
  }, [storage, sync])
  const f = folderText(folder)

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <section className="section" aria-labelledby="s-storage">
        <h2 className="h2" id="s-storage">
          Storage
        </h2>
        <dl className="kv">
          <dt>This device</dt>
          <dd>{storage.role === 'master' ? `${COMPUTER} · folder is the master copy` : 'Phone · run-time view'}</dd>
          <dt>Folder</dt>
          <dd>
            <span className={`tag ${f.cls}`}>{f.tag}</span>
            <div style={{ marginTop: 4 }}>{f.text}</div>
          </dd>
          {storage.lastImport && storage.lastImport.notDownloaded.length > 0 && (
            <>
              <dt>Not downloaded</dt>
              <dd>
                {storage.lastImport.notDownloaded.length} file(s) are still in {PLATFORM.cloud} and not on this {COMPUTER} yet. {PLATFORM.keepDownloaded}
              </dd>
            </>
          )}
          {storage.lastImport && storage.lastImport.syncCopies.length > 0 && (
            <>
              <dt>Sync copies</dt>
              <dd>
                {PLATFORM.cloud} made {storage.lastImport.syncCopies.length === 1 ? 'a copy' : `${storage.lastImport.syncCopies.length} copies`} because two devices changed a file at
                the same moment: {storage.lastImport.syncCopies.join(', ')}. Axolotl ignores them. Open each in {PLATFORM.files}, copy anything you need into the original, then
                delete the copy.
              </dd>
            </>
          )}
          {storage.lastImport && storage.lastImport.problems.length > 0 && (
            <>
              <dt>Unreadable files</dt>
              <dd>{storage.lastImport.problems.join(' · ')}</dd>
            </>
          )}
          {storage.lastConflicts.length > 0 && (
            <>
              <dt>Conflicts</dt>
              <dd>Kept your folder version. The other copy was saved as {storage.lastConflicts.join(', ')}.</dd>
            </>
          )}
          {storage.role === 'master' && (
            <>
              <dt>Earlier versions</dt>
              <dd>
                Before Axolotl overwrites or deletes a file, it keeps the old version (the last 10 of each file) in the hidden folder .labcompanion/history inside your lab book
                folder. {PLATFORM.showHidden}
              </dd>
            </>
          )}
        </dl>
        {storage.role === 'master' && (
          <div className="actions">
            {folder.state === 'needs_permission' && (
              <button className="btn primary" disabled={busy} onClick={act(async () => (await storage.folder.regrant(), storage.onFolderConnected()))}>
                Allow access
              </button>
            )}
            {folder.state === 'mismatch' ? (
              <>
                <button className="btn primary" disabled={busy} onClick={act(async () => (await storage.folder.confirmPicked(), storage.onFolderConnected()))}>
                  Use this folder
                </button>
                <button className="btn" disabled={busy} onClick={act(() => storage.folder.cancelPicked())}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                className={`btn ${folder.state === 'ready' ? '' : 'primary'}`}
                disabled={busy}
                onClick={act(async () => (await storage.folder.connect(), storage.onFolderConnected()))}
              >
                {folder.state === 'ready' ? 'Change folder' : folder.state === 'not_connected' ? 'Choose folder' : 'Find folder'}
              </button>
            )}
            {folder.state === 'ready' && (
              <button className="btn" disabled={busy} onClick={act(() => storage.folder.disconnect())}>
                Disconnect
              </button>
            )}
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="s-sync">
        <h2 className="h2" id="s-sync">
          Sync
        </h2>
        <dl className="kv">
          <dt>Connection</dt>
          <dd>{online ? 'Online' : 'Offline. Changes are kept on this device and sent when you are back online.'}</dd>
          <dt>Last sync</dt>
          <dd>{sync.lastSyncedAt ? new Date(sync.lastSyncedAt).toLocaleString('en-GB') : 'Not yet'}</dd>
          <dt>Waiting to send</dt>
          <dd className="num">{sync.pending}</dd>
          {sync.error && (
            <>
              <dt>Problem</dt>
              <dd>{sync.error}</dd>
            </>
          )}
        </dl>
        {failed.map((item) => (
          <div className="row" key={item.seq}>
            <span className="grow">
              <span className="tag warn">Rejected</span> {item.kind} · {item.lastError}
            </span>
            <button className="btn" onClick={act(() => storage.cache.discardFailed(item.seq!))}>
              Discard
            </button>
          </div>
        ))}
        <div className="actions">
          <button className="btn" disabled={busy || sync.state === 'syncing'} onClick={act(() => storage.syncNow())}>
            Sync now
          </button>
        </div>
      </section>
      <CloudSection busy={busy} act={act} />
    </>
  )
}

/** What the cloud holds, and what the Mac has taken out of it (see storage/offload.ts). */
function CloudSection({ busy, act }: { busy: boolean; act: (fn: () => Promise<unknown>) => () => Promise<void> }) {
  const { storage, sync } = useStorage()
  const [counts, setCounts] = useState<{ projects: number; items: number } | null>(null)
  const mac = storage.role === 'master' && storage.folder.ready
  useEffect(() => {
    if (mac) void storage.offloader.counts().then(setCounts)
  }, [storage, mac, sync])
  return (
    <section className="section" aria-labelledby="s-cloud">
      <h2 className="h2" id="s-cloud">
        Cloud storage
      </h2>
      <p className="hint">
        The cloud only holds what the phone needs day to day. Images and documents attached to experiments never leave your lab book folder. Anything untouched for{' '}
        {OFFLOAD_AFTER_DAYS} days (a quiet project with its experiments and runs, to-dos done long ago, past calendar entries, ended cultures) is taken out of the cloud
        once the folder is checked to hold it, and comes back as soon as you change it. Open runs, open to-dos, upcoming entries and live cultures always stay.
      </p>
      {mac && (
        <>
          <dl className="kv">
            <dt>Offloaded</dt>
            <dd>{counts ? `${counts.projects} project${counts.projects === 1 ? '' : 's'} · ${counts.items} record${counts.items === 1 ? '' : 's'} kept only in the folder` : '…'}</dd>
            {storage.lastOffload && storage.lastOffload.skipped > 0 && (
              <>
                <dt>Kept in the cloud</dt>
                <dd>{storage.lastOffload.skipped} item(s) whose folder copy could not be checked. Tried again later.</dd>
              </>
            )}
          </dl>
          <div className="actions">
            <button className="btn" disabled={busy} onClick={act(async () => (await storage.offloadNow(), setCounts(await storage.offloader.counts())))}>
              Tidy the cloud now
            </button>
          </div>
        </>
      )}
    </section>
  )
}
