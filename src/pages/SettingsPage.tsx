import { COMPUTER, PLATFORM } from '../lib/platform'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { useStorage } from '../storage/StorageProvider'
import type { FolderStatus } from '../storage/folder/folderStore'
import type { OutboxItem } from '../storage/cache'
import { NUMBER_FORMATS, setNumberFormat, useNumberFormat } from '../lib/numbers'
import { setTheme, useTheme, type Theme } from '../lib/theme'
import { PurgeProject } from '../projects/PurgeProject'
import { PageHead } from './Page'
import { NotificationSettings } from '../notify/NotificationSettings'

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'Follow the system' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

/** How this device looks and how it writes numbers. Both are per-device. */
function Appearance() {
  const t = useTheme()
  const f = useNumberFormat()
  return (
    <section className="section" aria-labelledby="s-look">
      <h2 className="h2" id="s-look">
        Appearance
      </h2>
      <div className="field">
        <label id="l-theme">Theme</label>
        <div className="choices" role="group" aria-labelledby="l-theme">
          {THEMES.map((x) => (
            <button key={x.id} type="button" aria-pressed={t === x.id} onClick={() => setTheme(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="hint">Dark follows the system setting unless you pin one here. Kept on this device.</p>
      </div>
      <div className="field">
        <label id="l-numbers">Numbers</label>
        <div className="choices" role="group" aria-labelledby="l-numbers">
          {NUMBER_FORMATS.map((x) => (
            <button key={x.id} type="button" aria-pressed={f === x.id} onClick={() => setNumberFormat(x.id)}>
              {x.example}
            </button>
          ))}
        </div>
        <p className="hint">Used wherever the app prints a number, and for reading what you type into a calculator.</p>
      </div>
    </section>
  )
}

function folderText(s: FolderStatus): { tag: string; cls: string; text: string } {
  switch (s.state) {
    case 'ready':
      return { tag: 'Connected', cls: 'ok', text: s.name }
    case 'needs_permission':
      return { tag: 'Needs permission', cls: 'warn', text: `${s.name}: the browser needs you to allow access again.` }
    case 'missing':
      return { tag: 'Not found', cls: 'warn', text: `${s.name} was moved, renamed or deleted. Choose it again.` }
    case 'mismatch':
      return { tag: 'Check folder', cls: 'warn', text: `${s.name} is not the folder this ${COMPUTER} was using.` }
    case 'not_connected':
      return { tag: 'Not connected', cls: 'warn', text: `No folder chosen yet. Pick ${PLATFORM.suggestedFolder}.` }
    case 'unsupported':
      return { tag: 'Run-time view', cls: 'idle', text: `This device shows what your ${COMPUTER} publishes and logs runs. Folder access needs Chrome or Edge on a Mac or Windows PC.` }
  }
}

export function SettingsPage() {
  const { storage, folder, sync, online } = useStorage()
  const { flow, backend, state, refresh, setRecoveryCodes, hold } = useAuth()
  const [failed, setFailed] = useState<OutboxItem[]>([])
  const [remaining, setRemaining] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void storage.cache.failed().then(setFailed)
  }, [storage, sync])
  useEffect(() => {
    backend.remainingRecoveryCodes().then(setRemaining, () => setRemaining(null))
  }, [backend])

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
  const f = folderText(folder)
  const email = state && 'session' in state ? state.session.email : ''

  return (
    <>
      <PageHead crumb="This device" title="Storage & security" />
      <div className="page">
        {error && <p className="error" role="alert">{error}</p>}

        <Appearance />

        <section className="section" aria-labelledby="s-storage">
          <h2 className="h2" id="s-storage">Storage</h2>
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
                <dd>{storage.lastImport.notDownloaded.length} file(s) are still in {PLATFORM.cloud} and not on this {COMPUTER} yet. {PLATFORM.keepDownloaded}</dd>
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
                  Before Axolotl overwrites or deletes a file, it keeps the old version (the last 10 of each file) in the hidden folder .labcompanion/history inside
                  your lab book folder. {PLATFORM.showHidden}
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
                <button className={`btn ${folder.state === 'ready' ? '' : 'primary'}`} disabled={busy} onClick={act(async () => (await storage.folder.connect(), storage.onFolderConnected()))}>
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
          <h2 className="h2" id="s-sync">Sync</h2>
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

        <NotificationSettings />

        <PurgeProject />

        <section className="section" aria-labelledby="s-security">
          <h2 className="h2" id="s-security">Security</h2>
          <dl className="kv">
            <dt>Account</dt>
            <dd>{email}</dd>
            <dt>Two-factor</dt>
            <dd>
              <span className="tag ok">On</span> authenticator app
            </dd>
            <dt>Version</dt>
            <dd className="mono">
              {import.meta.env.VITE_BUILD ?? 'dev'} · {location.host}
            </dd>
            <dt>Recovery codes</dt>
            <dd className="num">{remaining === null ? '—' : `${remaining} left`}</dd>
          </dl>
          <div className="actions">
            <button className="btn" disabled={busy} onClick={act(async () => setRecoveryCodes(await hold(() => flow.regenerateRecoveryCodes())))}>
              New recovery codes
            </button>
            <button
              className="btn dark"
              disabled={busy}
              onClick={act(async () => {
                await storage.cache.clearAll(['folder'])
                await flow.signOut()
                await refresh()
              })}
            >
              Sign out
            </button>
          </div>
        </section>
      </div>
    </>
  )
}
