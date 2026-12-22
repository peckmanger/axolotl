import { useRef, useState } from 'react'
import { bpLabel, gcPercent } from '../domain/enzymes'
import { readSequenceFile } from '../domain/genbank'
import type { SequenceModule } from '../domain/modules'
import { useOpenTab } from '../shell/tabs'
import { newPlasmid } from '../domain/plasmids'
import { usePlasmids } from '../plasmids/PlasmidsPages'
import { PlasmidMap } from '../plasmids/PlasmidMap'
import { SequenceView } from '../plasmids/SequenceView'
import { useTemplate } from './useDna'

// The DNA sequence element (V2.21.0). It is the anchor the PCR, digest and
// Gibson elements point at: pick a plasmid from the repository or drop a file
// in, and the step shows the map or the bases. The full editor is one click
// away in a tab of its own, so a protocol never becomes a place to annotate.

export function SequenceEditor({ m, onChange }: { m: SequenceModule; onChange: (m: SequenceModule) => void }) {
  const plasmids = usePlasmids()
  const file = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState<string | null>(null)
  const set = (patch: Partial<SequenceModule>) => onChange({ ...m, ...patch })
  const template = useTemplate(m)

  const take = async (f: File | undefined) => {
    if (!f) return
    setReading(null)
    try {
      const read = await readSequenceFile(f)
      if (!read || !read.sequence) {
        setReading('No sequence could be read out of that file.')
        return
      }
      set({ plasmidId: undefined, name: read.name || f.name, sequence: read.sequence, circular: read.circular })
    } catch (e) {
      setReading(e instanceof Error ? e.message : 'That file could not be read.')
    }
  }

  return (
    <div className="stack-s">
      <div className="field">
        <label htmlFor={`${m.id}-plasmid`}>Sequence</label>
        <select
          id={`${m.id}-plasmid`}
          className="input sm"
          value={m.plasmidId ?? (m.sequence ? 'own' : '')}
          onChange={(e) => {
            const v = e.target.value
            if (v === 'own') set({ plasmidId: undefined })
            else if (!v) set({ plasmidId: undefined, sequence: undefined })
            else {
              const p = plasmids.find((x) => x.id === v)
              set({ plasmidId: v, name: p?.name ?? m.name, sequence: undefined, circular: p?.circular ?? true })
            }
          }}
        >
          <option value="">Nothing chosen</option>
          {plasmids.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="own">A sequence of its own…</option>
        </select>
        <p className="hint">From the plasmid repository, so the map, the features and the primers come with it.</p>
      </div>

      {!m.plasmidId && (
        <>
          <div className="field">
            <label htmlFor={`${m.id}-name`}>Name</label>
            <input id={`${m.id}-name`} className="input sm" value={m.name} onChange={(e) => set({ name: e.target.value })} placeholder="PCR product, gBlock…" />
          </div>
          <div className="field">
            <label htmlFor={`${m.id}-seq`}>Bases</label>
            <textarea
              id={`${m.id}-seq`}
              className="input mono"
              rows={4}
              value={m.sequence ?? ''}
              onChange={(e) => set({ sequence: e.target.value })}
              placeholder="ATGC… — pasted, or from a file below"
            />
            <div className="actions tight">
              <button className="btn sm" type="button" onClick={() => file.current?.click()}>
                From a file…
              </button>
              <input
                ref={file}
                type="file"
                accept=".gb,.gbk,.genbank,.ape,.dna,.fasta,.fa,.seq,.txt"
                hidden
                onChange={(e) => void take(e.target.files?.[0])}
              />
            </div>
            {reading && <p className="error">{reading}</p>}
          </div>
          <label className="check">
            <input type="checkbox" checked={m.circular} onChange={(e) => set({ circular: e.target.checked })} />
            Circular
          </label>
        </>
      )}

      <div className="field">
        <label htmlFor={`${m.id}-view`}>Shown as</label>
        <select id={`${m.id}-view`} className="input sm" value={m.view} onChange={(e) => set({ view: e.target.value === 'sequence' ? 'sequence' : 'map' })}>
          <option value="map">A map</option>
          <option value="sequence">The bases</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      {template?.problem && <p className="hint">{template.problem}</p>}
      <SequencePreview m={m} />
    </div>
  )
}

/** What the step shows: the map or the bases, with the numbers under it. */
export function SequencePreview({ m }: { m: SequenceModule }) {
  const template = useTemplate(m)
  const plasmids = usePlasmids()
  const openTab = useOpenTab()
  const plasmid = m.plasmidId ? plasmids.find((p) => p.id === m.plasmidId) : undefined
  if (!template) return null
  if (template.problem) return <p className="muted">{template.problem}</p>
  const seq = template.sequence
  // A sequence written into the protocol is shown through the same views as a
  // repository plasmid, so it gets a plasmid-shaped object of its own.
  const shown = plasmid ?? { ...newPlasmid(template.name), sequence: seq, length: seq.length, circular: template.circular }
  return (
    <div className="seq-step">
      <div className="seq-step-head">
        <span className="strong">{template.name}</span>
        <span className="muted num">
          {bpLabel(seq.length)} · {template.circular ? 'circular' : 'linear'} · {gcPercent(seq).toFixed(0)} % GC
        </span>
        {plasmid && (
          <button className="linkbtn" type="button" onClick={() => openTab(`/plasmids/${plasmid.id}`, plasmid.name)}>
            Open the full editor
          </button>
        )}
      </div>
      {m.view === 'sequence' || !plasmid ? (
        <SequenceView
          plasmid={shown}
          features={shown.features}
          cuts={[]}
          primers={[]}
          show={{ features: true, cuts: false, primers: false, complement: false }}
          selection={null}
          onSelect={() => undefined}
        />
      ) : (
        <PlasmidMap plasmid={shown} features={shown.features} />
      )}
      {m.note && <p className="muted">{m.note}</p>}
    </div>
  )
}
