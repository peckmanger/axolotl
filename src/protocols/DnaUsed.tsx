import { useMemo, useState } from 'react'
import { bpLabel } from '../domain/enzymes'
import { plasmidLength } from '../domain/plasmids'
import { dnaEntries, moduleSummary, newModule, type Module, type SequenceModule } from '../domain/modules'
import { usePlasmids } from '../plasmids/PlasmidsPages'
import { useOpenTab } from '../shell/tabs'
import { SequenceEditor, SequencePreview } from '../dna/SequenceStep'
import { useTemplate } from '../dna/useDna'

// "Plasmids/DNA used in this protocol" (V2.25.0).
//
// One section at the top of every protocol that works on DNA. It is the only
// place a plasmid comes into a protocol: the steps below choose from what is
// listed here, and a step that searches the whole repository adds what it
// finds to this list, so the list always reads as a pre-summary of what the
// protocol uses.
//
// The entries are the protocol's own `sequence` modules — the same data as
// before, gathered in one place instead of scattered through the steps.

/** Which steps work on a DNA entry, in the words the steps use. */
export function usedBy(modules: Module[], entryId: string): Module[] {
  return modules.filter((m) => (m.type === 'pcr' || m.type === 'digest') && m.templateModule === entryId)
}

/** A new DNA entry for a plasmid from the repository. */
export function entryForPlasmid(id: string, name: string, circular: boolean): SequenceModule {
  const m = newModule('sequence') as SequenceModule
  return { ...m, plasmidId: id, name, circular }
}

/** The search over the whole plasmid repository, used here and inside a step. */
export function PlasmidSearch({ exclude = [], onPick, onOwn }: { exclude?: string[]; onPick: (p: { id: string; name: string; circular: boolean }) => void; onOwn?: () => void }) {
  const plasmids = usePlasmids()
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const hits = useMemo(() => {
    const pool = plasmids.filter((p) => !exclude.includes(p.id))
    const matched = q ? pool.filter((p) => `${p.name} ${p.source ?? ''} ${p.selection ?? ''}`.toLowerCase().includes(q)) : pool
    return matched.slice(0, 12)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plasmids, q, exclude.join(',')])
  return (
    <div className="dnau-search">
      <input
        className="input sm"
        aria-label="Search the plasmid repository"
        placeholder="Search the whole repository…"
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      {!plasmids.length && <p className="hint">The plasmid repository is empty on this device.</p>}
      <ul className="dnau-hits">
        {hits.map((p) => (
          <li key={p.id}>
            <button type="button" className="dnau-hit" onClick={() => onPick({ id: p.id, name: p.name, circular: p.circular })}>
              <span className="strong">{p.name}</span>
              <span className="muted num">
                {plasmidLength(p) ? bpLabel(plasmidLength(p)) : 'no length'} · {p.circular ? 'circular' : 'linear'}
              </span>
              {!p.sequence && <span className="tag idle">no sequence</span>}
            </button>
          </li>
        ))}
        {q && !hits.length && <li className="muted">Nothing in the repository matches that.</li>}
      </ul>
      {onOwn && (
        <button type="button" className="btn sm" onClick={onOwn}>
          A sequence of its own…
        </button>
      )}
    </div>
  )
}

/** One entry's heading line: what it is, and which steps use it. */
function EntryLine({ m, modules }: { m: SequenceModule; modules: Module[] }) {
  const template = useTemplate(m)
  const uses = usedBy(modules, m.id)
  const bp = template?.sequence.length ?? 0
  return (
    <>
      <span className="strong">{template?.name || m.name || 'Nothing chosen'}</span>
      <span className="muted num">
        {bp ? bpLabel(bp) : 'no sequence'} · {m.circular ? 'circular' : 'linear'}
      </span>
      <span className="muted small">{uses.length ? `used by ${uses.map((u) => moduleSummary(u)).join(', ')}` : 'not used by a step yet'}</span>
    </>
  )
}

/** The section while the protocol is being written. */
export function DnaUsedEditor({
  m,
  modules,
  onAdd,
  onChangeEntry,
  onRemoveEntry,
}: {
  m: Module
  modules: Module[]
  onAdd: (entry: SequenceModule) => void
  onChangeEntry: (entry: SequenceModule) => void
  onRemoveEntry: (id: string) => void
}) {
  const entries = dnaEntries(modules)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const openTab = useOpenTab()

  const addPlasmid = (p: { id: string; name: string; circular: boolean }) => {
    const entry = entryForPlasmid(p.id, p.name, p.circular)
    onAdd(entry)
    setAdding(false)
    setOpen(null)
  }
  const addOwn = () => {
    const entry = newModule('sequence') as SequenceModule
    onAdd(entry)
    setAdding(false)
    setOpen(entry.id)
  }

  return (
    <section className="dnau" aria-label="Plasmids and DNA used in this protocol">
      <div className="dnau-head">
        <h3>Plasmids/DNA used in this protocol</h3>
        <span className="muted small">
          {entries.length ? `${entries.length} piece${entries.length === 1 ? '' : 's'} of DNA` : 'Nothing yet'} · the steps below choose from this list
        </span>
      </div>
      <ul className="dnau-list">
        {entries.map((e) => (
          <li key={e.id} className={open === e.id ? 'on' : undefined}>
            <div className="dnau-row">
              <EntryLine m={e} modules={modules} />
              <span className="mcard-tools">
                {e.plasmidId && (
                  <button type="button" className="linkbtn" onClick={() => openTab(`/plasmids/${e.plasmidId}`, e.name || 'Plasmid')}>
                    Open the full editor
                  </button>
                )}
                <button type="button" className="linkbtn" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                  {open === e.id ? 'Close' : 'Change'}
                </button>
                <button type="button" className="iconbtn" aria-label={`Remove ${e.name || 'this DNA'}`} onClick={() => onRemoveEntry(e.id)}>
                  ×
                </button>
              </span>
            </div>
            {open === e.id ? (
              <div className="dnau-body">
                <SequenceEditor m={e} onChange={onChangeEntry} />
              </div>
            ) : (
              <div className="dnau-body">
                <SequencePreview m={e} compact />
              </div>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <PlasmidSearch exclude={entries.map((e) => e.plasmidId).filter((x): x is string => !!x)} onPick={addPlasmid} onOwn={addOwn} />
      ) : (
        <div className="actions tight">
          <button type="button" className="btn sm" onClick={() => setAdding(true)}>
            Add a plasmid or sequence…
          </button>
        </div>
      )}
      {m.type === 'dna_used' && m.note && <p className="muted">{m.note}</p>}
    </section>
  )
}

/** The section in a locked protocol, in an experiment and during a run. */
export function DnaUsedView({ m, modules }: { m: Module; modules: Module[] }) {
  const entries = dnaEntries(modules)
  if (!entries.length) return null
  return (
    <section className="dnau" aria-label="Plasmids and DNA used in this protocol">
      <div className="dnau-head">
        <h3>Plasmids/DNA used in this protocol</h3>
        <span className="muted small">What every step below works on</span>
      </div>
      <ul className="dnau-list">
        {entries.map((e) => (
          <li key={e.id}>
            <div className="dnau-row">
              <EntryLine m={e} modules={modules} />
            </div>
            <div className="dnau-body">
              <SequencePreview m={e} compact />
            </div>
          </li>
        ))}
      </ul>
      {m.type === 'dna_used' && m.note && <p className="muted">{m.note}</p>}
    </section>
  )
}
