import { Link } from 'react-router-dom'
import { archiveTemplate, planDelete, versionRow, type Template } from '../domain/protocols'
import { useAction } from '../lib/useAction'
import { useTemplates } from '../projects/ProjectsPages'
import { useCanAuthor, useRecords, useStorage } from '../storage/StorageProvider'

// Protocols you archived. They are out of the library and the pickers, and
// wait here until you restore them or delete them for good. Deleting for good
// is only offered here, so a protocol is never one click from gone.

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export function ProtocolArchive() {
  const { storage } = useStorage()
  const { canAuthor, reason } = useCanAuthor()
  const { busy, error, run } = useAction()
  // Yours only: a labmate's archived protocol waits in their archive.
  const own = new Set(useRecords('protocol_versions').map((r) => r.id))
  const archived = useTemplates().filter((t) => t.archived && own.has(t.latest.id))
  const runs = useRecords('runs', { includeDeleted: true })
  const used = new Set(runs.map((r) => String((r.data as { protocol_version_id?: string }).protocol_version_id ?? '')))
  const runsOf = (t: Template) => runs.filter((r) => t.versions.some((v) => v.id === (r.data as { protocol_version_id?: string }).protocol_version_id)).length

  const restore = (t: Template) =>
    run(async () => {
      for (const v of archiveTemplate(t, null)) await storage.save('protocol_versions', versionRow(v))
    })

  const deleteForGood = (t: Template) => {
    const n = runsOf(t)
    const q = `Delete “${t.latest.name}” and all ${t.versions.length} version${t.versions.length === 1 ? '' : 's'} for good? This cannot be undone.${
      n ? ` ${n} run${n === 1 ? '' : 's'} in the lab book used it; they keep their own copy of the protocol.` : ''
    }`
    if (!confirm(q)) return
    void run(async () => {
      const { purge, retire } = planDelete(t, used)
      const now = new Date().toISOString()
      for (const id of purge) {
        try {
          await storage.purge('protocol_versions', [id])
        } catch {
          // The server still knows a run that used it (one this device has
          // not seen yet): keep the row, hidden, so that run stays whole.
          const v = t.versions.find((x) => x.id === id)!
          await storage.save('protocol_versions', versionRow({ ...v, deleted_at: now }))
        }
      }
      for (const v of retire) await storage.save('protocol_versions', versionRow({ ...v, deleted_at: now }))
    })
  }

  return (
    <section className="section" aria-labelledby="s-archive">
      <h2 className="h2" id="s-archive">
        Protocol archive
      </h2>
      <p className="hint">
        Archive a protocol from its own page. It leaves the library and the pickers, and waits here until you restore it or delete it for good. Experiments and runs that
        used it are not affected.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!canAuthor && reason && storage.role === 'master' && <p className="notice">{reason}</p>}
      {archived.length === 0 ? (
        <div className="row muted">The archive is empty.</div>
      ) : (
        archived.map((t) => (
          <div className="row" key={t.templateId}>
            <span className="grow">
              <Link to={`/protocols/${t.templateId}`} className="strong">
                {t.latest.name}
              </Link>
              <span className="muted small">
                {' '}
                · {t.versions.length} version{t.versions.length === 1 ? '' : 's'}
                {t.latest.folder ? ` · ${t.latest.folder}` : ''} · archived {day(t.latest.archived_at)}
              </span>
            </span>
            {canAuthor && (
              <span className="actions tight" style={{ paddingTop: 0 }}>
                <button className="btn" disabled={busy} onClick={() => void restore(t)}>
                  Restore
                </button>
                <button className="btn danger" disabled={busy} onClick={() => deleteForGood(t)}>
                  Delete for good
                </button>
              </span>
            )}
          </div>
        ))
      )}
    </section>
  )
}
