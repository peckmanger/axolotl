import { useState } from 'react'
import { SidePanel } from '../shell/SidePanel'
import { num } from './format'
import { BUILT_IN, newPolymerase, polymerases, removePolymerase, resetPolymerase, savePolymerase, usePolymerases, type Polymerase } from './polymerases'

// Where you add a polymerase or change one. Everything that moves with the
// enzyme lives here: what goes in the mix, how fast it extends, and the
// temperatures and times the cycler needs.

type NumKey =
  | 'bufferX'
  | 'primerUM'
  | 'dntpUM'
  | 'dntpStockMM'
  | 'ulPer50'
  | 'cycles'
  | 'initialC'
  | 'initialS'
  | 'denatureC'
  | 'denatureS'
  | 'annealS'
  | 'extendC'
  | 'secPerKb'
  | 'minExtendS'
  | 'finalS'
  | 'annealC'

const MIX: { key: NumKey; label: string; unit: string }[] = [
  { key: 'bufferX', label: 'Buffer strength', unit: '×' },
  { key: 'primerUM', label: 'Each primer, final', unit: 'µM' },
  { key: 'dntpUM', label: 'Each dNTP, final', unit: 'µM' },
  { key: 'dntpStockMM', label: 'Your dNTP mix', unit: 'mM' },
  { key: 'ulPer50', label: 'Enzyme per 50 µL reaction', unit: 'µL' },
]

const CYCLE: { key: NumKey; label: string; unit: string }[] = [
  { key: 'initialC', label: 'Initial denaturation', unit: '°C' },
  { key: 'initialS', label: 'Initial denaturation time', unit: 's' },
  { key: 'cycles', label: 'Cycles', unit: '' },
  { key: 'denatureC', label: 'Denaturation', unit: '°C' },
  { key: 'denatureS', label: 'Denaturation time', unit: 's' },
  { key: 'annealC', label: 'Annealing, if you give none', unit: '°C' },
  { key: 'annealS', label: 'Annealing time', unit: 's' },
  { key: 'extendC', label: 'Elongation', unit: '°C' },
  { key: 'secPerKb', label: 'Elongation speed', unit: 's per kb' },
  { key: 'minExtendS', label: 'Shortest elongation', unit: 's' },
  { key: 'finalS', label: 'Final extension time', unit: 's' },
]

export function PolymerasesButton() {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Polymerase | null>(null)
  const list = usePolymerases()

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        Polymerases
      </button>
      {open && (
        <SidePanel title={editing ? editing.name || 'New polymerase' : 'Polymerases'} onClose={() => (editing ? setEditing(null) : setOpen(false))}>
          {editing ? (
            <Editor
              p={editing}
              onSave={(x) => {
                savePolymerase(x)
                setEditing(null)
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div className="stack">
              <p className="hint">
                The built-in four follow NEB's published conditions. Change anything that does not match your bench, or add your own: the mix, the elongation speed and the cycler
                temperatures all come from here. Kept on this device.
              </p>
              {list.map((p) => (
                <div key={p.id} className="row-between pol-row">
                  <div>
                    <strong>{p.name || 'Unnamed'}</strong>
                    <p className="hint">
                      {p.bufferX}× {p.buffer} · {p.primerUM} µM primers · {p.extendC} °C, {p.secPerKb} s/kb · {p.cycles} cycles
                    </p>
                  </div>
                  <div className="actions">
                    <button className="btn sm" onClick={() => setEditing({ ...p })}>
                      Edit
                    </button>
                    {p.builtIn ? (
                      <button className="btn sm" onClick={() => resetPolymerase(p.id)} disabled={JSON.stringify(BUILT_IN.find((b) => b.id === p.id)) === JSON.stringify(p)}>
                        Reset
                      </button>
                    ) : (
                      <button className="btn sm" onClick={() => removePolymerase(p.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div>
                <button className="btn primary" onClick={() => setEditing(newPolymerase())}>
                  Add a polymerase
                </button>
              </div>
            </div>
          )}
        </SidePanel>
      )}
    </>
  )
}

function Editor({ p, onSave, onCancel }: { p: Polymerase; onSave: (p: Polymerase) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(p)
  const set = (k: keyof Polymerase, value: string | number) => setDraft((d) => ({ ...d, [k]: value }))
  const setNum = (k: NumKey, raw: string) => setDraft((d) => ({ ...d, [k]: Number.isNaN(num(raw)) ? 0 : num(raw) }))
  const clash = draft.name.trim() !== '' && polymerases().some((x) => x.id !== draft.id && x.name.trim().toLowerCase() === draft.name.trim().toLowerCase())

  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pol-name">Name</label>
        <input id="pol-name" className="input" value={draft.name} placeholder="Phusion, KAPA HiFi, …" onChange={(e) => set('name', e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="pol-buffer">Buffer name</label>
        <input id="pol-buffer" className="input" value={draft.buffer} placeholder="HF buffer" onChange={(e) => set('buffer', e.target.value)} />
      </div>
      <h3 className="h3">The mix</h3>
      {MIX.map((f) => (
        <NumField key={f.key} id={f.key} label={f.label} unit={f.unit} value={draft[f.key]} onChange={(x) => setNum(f.key, x)} />
      ))}
      <h3 className="h3">The cycler</h3>
      {CYCLE.map((f) => (
        <NumField key={f.key} id={f.key} label={f.label} unit={f.unit} value={draft[f.key]} onChange={(x) => setNum(f.key, x)} />
      ))}
      {clash && <p className="notice">Another polymerase already has that name.</p>}
      <div className="actions">
        <button className="btn primary" disabled={!draft.name.trim()} onClick={() => onSave({ ...draft, name: draft.name.trim() })}>
          Save
        </button>
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function NumField({ id, label, unit, value, onChange }: { id: string; label: string; unit: string; value: number; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={`pol-${id}`} className={/[µ×°]/.test(unit) ? 'keepcase' : undefined}>
        {label}
      </label>
      <div className="with-unit">
        <input id={`pol-${id}`} className="input num" inputMode="decimal" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        {unit && <span className="unit-label">{unit}</span>}
      </div>
    </div>
  )
}
