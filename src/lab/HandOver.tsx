import { useEffect, useState } from 'react'
import { useAction } from '../lib/useAction'
import { useStorage } from '../storage/StorageProvider'

interface Preview {
  kinds: Record<string, { library: number; all: number }>
  offloaded: number
}
const NAMES: [string, string, string][] = [
  ['projects', 'project', 'projects'],
  ['experiments', 'experiment', 'experiments'],
  ['protocol_versions', 'protocol version', 'protocol versions'],
  ['plasmids', 'plasmid', 'plasmids'],
  ['primers', 'primer', 'primers'],
  ['reagents', 'reagent', 'reagents'],
  ['recipes', 'recipe', 'recipes'],
  ['instruments', 'instrument', 'instruments'],
  ['culture_lines', 'culture', 'cultures'],
]

/** Gives what somebody who left owned to a successor (V2.35.0). In the admin's panel, once the account is closed. */
export function HandOver({ id, name, people }: { id: string; name: string; people: { id: string; name: string }[] }) {
  const { storage } = useStorage()
  const { busy, error, run } = useAction()
  const remote = storage.lab!.remote
  const [to, setTo] = useState('')
  const [all, setAll] = useState(true)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [done, setDone] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    // Nothing to offer when the database does not know it yet, or offline.
    remote.call<Preview>('admin_handover_preview', { p_from: id }).then((p) => live && setPreview(p), () => live && setPreview(null))
    return () => {
      live = false
    }
  }, [remote, id, done])

  if (!preview) return null
  const has = NAMES.flatMap(([k, one, many]) => {
    const n = preview.kinds[k]?.[all ? 'all' : 'library'] ?? 0
    return n ? [`${n} ${n === 1 ? one : many}`] : []
  })
  const anything = NAMES.some(([k]) => preview.kinds[k]?.all)
  const who = people.find((p) => p.id === to)?.name ?? ''
  const go = () => {
    if (!confirm(`Hand over to ${who}?\n\n${has.join(', ')}.\n\nThis cannot be undone in one step: to give it back, you would have to hand it over again.`)) return
    void run(async () => {
      await remote.call('admin_hand_over', { p_from: id, p_to: to, p_all: all })
      setDone(who)
      setTo('')
      await storage.lab!.refresh()
      await storage.syncNow()
    })
  }
  return (
    <div className="field handover">
      <span className="label">Hand over</span>
      {done && (
        <p role="status">
          <b>Done.</b> {done} has it after the next sync, and it goes into their folder.
        </p>
      )}
      {!anything ? (
        <p className="hint">{name} owns nothing that can be handed over.</p>
      ) : (
        <>
          <label className="check">
            <input type="radio" name="handover" checked={all} onChange={() => setAll(true)} />
            All work: projects, experiments, runs, and everything in the repositories
          </label>
          <label className="check">
            <input type="radio" name="handover" checked={!all} onChange={() => setAll(false)} />
            Only what is in the lab library
          </label>
          <p className="hint">
            {has.length ? `${has.join(', ')}. ` : 'There is nothing in the lab library. '}
            {all && `Unfiled notes and to-dos, the calendar, and samples with their storage boxes stay with ${name}. Numbers, signatures and names on entries do not change. Attached files are only in ${name}’s own folder.`}
          </p>
          {all && preview.offloaded > 0 && (
            <p className="notice">
              {preview.offloaded} project{preview.offloaded === 1 ? ' is' : 's are'} only in {name}’s folder, because nobody touched {preview.offloaded === 1 ? 'it' : 'them'} for two months. Let {name} back in to press “Bring back to phone” there first, or the experiments in {preview.offloaded === 1 ? 'it' : 'them'} are not handed over.
            </p>
          )}
          <div className="actions">
            <select className="input sm" aria-label="Hand over to" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose a successor</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn" disabled={busy || !to || !has.length} onClick={go}>
              {busy ? 'Handing over…' : 'Hand over'}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
