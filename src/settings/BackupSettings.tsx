import { useEffect, useRef, useState } from 'react'
import {
  BACKUP_EVERY_DAYS,
  LAST_BACKUP_KEY,
  accountCounts,
  backupDue,
  makeBackup,
  readBackup,
  restoreBackup,
  restoreDrill,
  type RestoreReport,
} from '../domain/backup'
import { cloudSize, shareBytes, shareUsed } from '../domain/cloudShare'
import { useLabState } from '../lab/useLab'
import { setBackupSettings, useBackupSettings } from '../lib/backupStore'
import { appVersion } from './About'
import { useAction } from '../lib/useAction'
import { RichText } from '../notes/RichText'
import type { CloudUsage } from '../storage/sync/remote'
import { useStorage } from '../storage/StorageProvider'

// Settings → Backup and security (V2.30.0): the whole account as one zip, the
// drill for putting it back, what the cloud is holding, and the switch that
// stops this device syncing.

const niceDay = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never')

export function BackupSettings() {
  const { storage, sync } = useStorage()
  const settings = useBackupSettings()
  const lab = useLabState()
  const { busy, error, run } = useAction()
  const [last, setLast] = useState<string | null>(null)
  const [report, setReport] = useState<RestoreReport | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [usage, setUsage] = useState<CloudUsage[] | null>(null)
  const [usageProblem, setUsageProblem] = useState<string | null>(null)
  const [admins, setAdmins] = useState(1)
  const [drill, setDrill] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void storage.cache.getMeta<string>(LAST_BACKUP_KEY).then((v) => setLast(v ?? null))
  }, [storage])

  useEffect(() => {
    let live = true
    const ask = storage.sync.remote.usage
    if (!ask) {
      setUsageProblem('This copy of Axolotl is running without a server, so there is nothing in the cloud to measure.')
      return
    }
    void ask
      .call(storage.sync.remote)
      .then(
        (u) => live && setUsage(u),
        (e: unknown) =>
          live &&
          setUsageProblem(
            `Axolotl could not read the cloud usage: ${e instanceof Error ? e.message : String(e)}. Run the V2.30.0 migration (SETUP.md, Part 26) if you have not yet.`,
          ),
      )
    return () => {
      live = false
    }
  }, [storage])

  const isAdmin = !!lab?.admin
  useEffect(() => {
    if (!isAdmin || !storage.lab) return
    let live = true
    storage.lab.remote
      .call<{ people: { admin: boolean; deactivated_at: string | null }[] }>('admin_overview')
      .then((o) => live && setAdmins(o.people.filter((p) => p.admin && !p.deactivated_at).length))
      .catch(() => undefined) // offline: one admin is the usual case
    return () => {
      live = false
    }
  }, [storage, isAdmin])

  const due = backupDue(last, sync.pending ?? 0, new Date(), settings.everyDays)
  const used = usage?.reduce((n, u) => n + u.bytes, 0) ?? 0
  // Without labs on the server there is one account, and it is the admin's.
  // The server tells only admins who else is one, so members count with one.
  const admin = lab?.admin ?? true
  const members = Math.max(1, (lab?.people.length ?? 1) - 1)
  const share = shareBytes(settings.cloudMb, { admin, admins, members })

  const download = () =>
    run(async () => {
      const made = await makeBackup(storage, { version: appVersion(), paperPdfs: settings.paperPdfs })
      const url = URL.createObjectURL(made.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = made.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      const at = made.manifest.madeAt
      await storage.cache.setMeta(LAST_BACKUP_KEY, at)
      setLast(at)
      const records = Object.values(made.manifest.counts).reduce((n, c) => n + c, 0)
      setSaid(`${made.name} · ${records} records${made.manifest.files ? ` and ${made.manifest.files} files` : ', no files (the folder was not connected)'}.`)
    })

  const restore = (chosen: File) =>
    run(async () => {
      setReport(null)
      setSaid(null)
      const contents = await readBackup(await chosen.arrayBuffer())
      const counts = await accountCounts(storage)
      const held = Object.values(counts).reduce((n, c) => n + c, 0)
      const records = contents.records.length
      const ok = confirm(
        held
          ? `This account already holds ${held} records. Restoring ${records} records from the backup will add only what is missing and change nothing that is here. Go on?`
          : `Restore ${records} records${contents.files.length ? ` and ${contents.files.length} files` : ''} into this account?`,
      )
      if (!ok) return
      setReport(await restoreBackup(storage, contents, { force: true }))
      if (file.current) file.current.value = ''
    })

  return (
    <section className="section" aria-labelledby="s-backup">
      <h2 className="h2" id="s-backup">
        Backup and security
      </h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {said && <p className="notice">{said}</p>}

      <h3 className="h3">Everything as one file</h3>
      <p className="hint">
        A zip of the whole account: every record as JSON, laid out exactly like the lab book folder, the runs and protocols also as readable Markdown, and the
        images and documents when the folder is connected. Keep it somewhere that is not this computer.
      </p>
      <p className={due.due ? 'notice' : 'hint'}>
        {due.why} {due.due ? 'A backup is due.' : ''} Last backup: {niceDay(last)}.
      </p>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={() => void download()}>
          {busy ? 'Working…' : 'Download a backup'}
        </button>
        <button className="btn" onClick={() => setDrill(!drill)} aria-expanded={drill}>
          {drill ? 'Hide the drill' : 'Read the restore drill'}
        </button>
      </div>
      <label className="checkline" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={settings.paperPdfs} onChange={(e) => setBackupSettings({ paperPdfs: e.target.checked })} />
        <span>Include the PDFs of your papers</span>
      </label>
      <p className="hint">A large library makes a large zip. Without them the entries, folders and annotations are still in it.</p>
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="backup-every">Ask for a backup every</label>
        <div className="with-unit">
          <input
            id="backup-every"
            className="input sm num"
            type="number"
            min={1}
            max={365}
            value={settings.everyDays}
            onChange={(e) => setBackupSettings({ everyDays: Math.max(1, Math.round(Number(e.target.value) || BACKUP_EVERY_DAYS)) })}
          />
          <span className="unit-label keepcase">days</span>
        </div>
        <p className="hint">Sooner after a heavy spell: a fortnight with a couple of hundred changes and no backup asks as well.</p>
      </div>
      {drill && (
        <div className="card">
          <RichText text={restoreDrill()} />
        </div>
      )}

      <h3 className="h3">Restoring</h3>
      <p className="hint">
        Meant for an empty account on a computer with the lab book folder connected. Records already here are never overwritten: a restore only adds what is
        missing, so it is also the way to put back a single thing you lost.
      </p>
      <div className="actions">
        <input
          ref={file}
          id="backup-file"
          className="input sm"
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            if (chosen) void restore(chosen)
          }}
          aria-label="Restore from a backup"
        />
      </div>
      {report && (
        <div className="card">
          <p>
            <strong>
              {report.written} restored, {report.skipped} already here.
            </strong>
          </p>
          {report.problems.length > 0 && (
            <>
              <p className="hint">These could not be put back:</p>
              <ul className="stack" style={{ paddingLeft: 18, margin: 0 }}>
                {report.problems.slice(0, 20).map((p) => (
                  <li key={p} className="hint">
                    {p}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <h3 className="h3">What the cloud is holding</h3>
      {usageProblem && <p className="hint">{usageProblem}</p>}
      {usage && lab !== undefined && (
        <>
          <p>
            <strong>
              {cloudSize(used)} of your {cloudSize(share)}
            </strong>{' '}
            <span className="muted">· {shareUsed(used, share)} · approximate, counting the rows themselves</span>
          </p>
          <div className="meter" role="img" aria-label={`${shareUsed(used, share)} of your share used`}>
            <span style={{ width: `${Math.min(100, (100 * used) / share)}%` }} />
          </div>
          <p className="hint">
            {admin
              ? 'Half of the plan is the admin’s. Everybody else shares the other half equally.'
              : `Half of the plan is the admin’s. The other half is shared equally by everybody else, now ${members === 1 ? '1 person' : `${members} people`}.`}{' '}
            Nothing is blocked when somebody goes over their share.
          </p>
          <div className="table-wrap">
            <table className="tbl rows">
              <thead>
                <tr>
                  <th>Table</th>
                  <th className="num">Rows</th>
                  <th className="num">Size</th>
                </tr>
              </thead>
              <tbody>
                {usage
                  .slice()
                  .sort((a, b) => b.bytes - a.bytes)
                  .map((u) => (
                    <tr key={u.kind}>
                      <td>{u.kind.replace(/_/g, ' ')}</td>
                      <td className="num">{u.rows.toLocaleString('en-GB')}</td>
                      <td className="num">{cloudSize(u.bytes)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="grid-two">
        <div className="field">
          <label htmlFor="cloud-mb">The plan&rsquo;s database allowance</label>
          <div className="with-unit">
            <input
              id="cloud-mb"
              className="input sm num"
              type="number"
              min={1}
              value={settings.cloudMb}
              onChange={(e) => setBackupSettings({ cloudMb: Math.max(1, Number(e.target.value) || 500) })}
            />
            <span className="unit-label keepcase">MB</span>
          </div>
          <p className="hint">Supabase&rsquo;s free plan gives 500 MB.</p>
        </div>
      </div>

      <h3 className="h3">This device</h3>
      <label className="checkline">
        <input
          type="checkbox"
          checked={settings.syncPaused}
          onChange={(e) => {
            setBackupSettings({ syncPaused: e.target.checked })
            storage.syncPaused = e.target.checked
            if (!e.target.checked) void storage.syncNow()
          }}
        />
        <span>Stop syncing on this device</span>
      </label>
      <p className="hint">
        Nothing is sent or fetched while this is on. Changes you make are still saved here and still queued, and they go up the moment you switch it back on. On
        the computer the lab book folder is still written, because the folder is the master copy. Use it on a phone you have lost patience with — or lost: pair
        it with a new password and a fresh second factor under Security.
      </p>
    </section>
  )
}
