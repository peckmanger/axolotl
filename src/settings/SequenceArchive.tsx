import { useAction } from '../lib/useAction'
import { plasmidRow, primerRow, type Plasmid, type Primer } from '../domain/plasmids'
import { usePlasmidRecords, usePrimerRecords } from '../plasmids/PlasmidsPages'
import { useCanWrite, useStorage } from '../storage/StorageProvider'

// Plasmids and primers you archived. They are out of the repository and out
// of every picker, and wait here until you restore them or delete them for
// good. Deleting for good is only offered here, so nothing in the repository
// is one click from gone.

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export function SequenceArchive() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('plasmids')
  const { busy, error, run } = useAction()
  const plasmids = usePlasmidRecords(true).filter((p) => p.archived_at)
  const primers = usePrimerRecords(true).filter((p) => p.archived_at)

  const restorePlasmid = (p: Plasmid) => run(() => storage.save('plasmids', plasmidRow({ ...p, archived_at: null })))
  const restorePrimer = (p: Primer) => run(() => storage.save('primers', primerRow({ ...p, archived_at: null })))

  const deletePlasmid = (p: Plasmid) => {
    if (!confirm(`Delete “${p.name}” for good? The record goes; a file of its own in plasmids/files stays in the folder.`)) return
    void run(async () => {
      try {
        await storage.purge('plasmids', [p.id])
      } catch {
        // The server would not let it go (another device has not synced yet):
        // keep the row, hidden, which is what deleted_at is for.
        await storage.save('plasmids', plasmidRow({ ...p, deleted_at: new Date().toISOString() }))
      }
    })
  }

  const deletePrimer = (p: Primer) => {
    if (!confirm(`Delete “${p.name}” for good?`)) return
    void run(async () => {
      try {
        await storage.purge('primers', [p.id])
      } catch {
        await storage.save('primers', primerRow({ ...p, deleted_at: new Date().toISOString() }))
      }
    })
  }

  return (
    <section className="section" aria-labelledby="s-seq-archive">
      <h2 className="h2" id="s-seq-archive">
        Plasmid and primer archive
      </h2>
      <p className="hint">Archive a plasmid or a primer from its own page. It waits here until you restore it or delete it for good.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!canWrite && <p className="hint">{reason}</p>}
      {plasmids.length === 0 && primers.length === 0 ? (
        <p className="hint">Nothing is archived.</p>
      ) : (
        <>
          {plasmids.length > 0 && (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Plasmid</th>
                  <th>Archived</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plasmids.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{day(p.archived_at)}</td>
                    <td className="actions">
                      <button className="btn" disabled={!canWrite || busy} onClick={() => void restorePlasmid(p)}>
                        Restore
                      </button>
                      <button className="btn" disabled={!canWrite || busy} onClick={() => deletePlasmid(p)}>
                        Delete for good
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {primers.length > 0 && (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Primer</th>
                  <th>Archived</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {primers.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.name} <small className="mono muted">{p.sequence.slice(0, 24)}</small>
                    </td>
                    <td>{day(p.archived_at)}</td>
                    <td className="actions">
                      <button className="btn" disabled={!canWrite || busy} onClick={() => void restorePrimer(p)}>
                        Restore
                      </button>
                      <button className="btn" disabled={!canWrite || busy} onClick={() => deletePrimer(p)}>
                        Delete for good
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  )
}
