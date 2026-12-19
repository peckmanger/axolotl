import { useEffect, useState } from 'react'
import { customCommands, HASH_KINDS, saveCustomCommands, validName, BUILTIN_COMMANDS, type HashCommand, type HashKind } from '../domain/hashCommands'
import { instruments, setInstruments, type InstrumentKind } from '../domain/instruments'
import { useCommands } from '../protocols/HashInput'
import { LadderManager } from '../gels/GelEditor'
import { setChainSettings, useChainSettings, type ChainSettings } from '../domain/chainRules'

// Settings → Protocol editor: the # commands (built-in ones for reference,
// your own to add and remove), the incubators and microscopes steps offer,
// and the ladder database.

export function EditorSettings() {
  return (
    <>
      <HashCommandSettings />
      <ChainRuleSettings />
      <InstrumentSettings kind="incubator" title="Incubators" />
      <InstrumentSettings kind="microscope" title="Microscopes" />
      <section className="section" aria-labelledby="s-ladders">
        <h2 className="h2" id="s-ladders">
          Ladders
        </h2>
        <p className="hint">Offered in gel and blot blocks. The common NEB, Thermo and Bio-Rad ladders are built in; add the ones your lab uses.</p>
        <LadderManager />
      </section>
    </>
  )
}

const example = (c: Pick<HashCommand, 'name' | 'kind' | 'unit' | 'text'>) =>
  c.kind === 'counter' ? `${c.name} 1, ${c.name} 2…` : c.kind === 'time' ? '09:00, or 09:00 next day' : c.kind === 'value' ? `37${c.unit ? ` ${c.unit}` : ''}` : (c.text ?? '')

function HashCommandSettings() {
  const list = useCommands()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<HashKind>('counter')
  const [unit, setUnit] = useState('')
  const [text, setText] = useState('')
  const [description, setDescription] = useState('')
  const taken = list.some((c) => c.name.toLowerCase() === name.trim().toLowerCase() && !c.builtin)
  const ok = validName(name.trim()) && !taken && (kind !== 'snippet' || !!text.trim())
  const add = () => {
    if (!ok) return
    const c: HashCommand = {
      name: name.trim(),
      kind,
      description: description.trim() || HASH_KINDS.find((k) => k.id === kind)!.label,
      ...(kind === 'value' && unit.trim() ? { unit: unit.trim() } : {}),
      ...(kind === 'snippet' ? { text: text.trim() } : {}),
    }
    saveCustomCommands([...customCommands(), c])
    setName('')
    setUnit('')
    setText('')
    setDescription('')
  }
  const overridden = (c: HashCommand) => !c.builtin && BUILTIN_COMMANDS.some((b) => b.name.toLowerCase() === c.name.toLowerCase())

  return (
    <section className="section" aria-labelledby="s-hash">
      <h2 className="h2" id="s-hash">
        # commands
      </h2>
      <p className="hint">
        Type <b>#</b> in a step’s text in the protocol editor and pick one of these. Numbered items count up through the protocol and can point back at one already there; times tell the schedule when a day starts.
      </p>
      <div className="table-wrap">
        <table className="tbl hash-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>What it does</th>
              <th>Gives</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.name}>
                <td className="strong nowrap">#{c.name}</td>
                <td>
                  {c.description}
                  <br />
                  <small className="muted">
                    {HASH_KINDS.find((k) => k.id === c.kind)?.label}
                    {c.builtin ? ' · built in' : overridden(c) ? ' · yours, replaces the built-in one' : ' · yours'}
                  </small>
                </td>
                <td className="muted">{example(c)}</td>
                <td className="tight">
                  {!c.builtin && (
                    <button type="button" className="iconbtn" aria-label={`Delete #${c.name}`} onClick={() => confirm(`Delete #${c.name}? Text already using it keeps its words.`) && saveCustomCommands(customCommands().filter((x) => x.name !== c.name))}>
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="eyebrow" style={{ marginTop: 18 }}>
        Add your own
      </div>
      <div className="hash-add">
        <div className="field">
          <label htmlFor="hc-name">Name (what you type after #)</label>
          <input id="hc-name" className="input sm" value={name} placeholder="e.g. Column" onChange={(e) => setName(e.target.value.replace(/\s/g, ''))} />
        </div>
        <div className="field">
          <label htmlFor="hc-kind">What it does</label>
          <select id="hc-kind" className="input sm" value={kind} onChange={(e) => setKind(e.target.value as HashKind)}>
            {HASH_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        {kind === 'value' && (
          <div className="field">
            <label htmlFor="hc-unit">Unit</label>
            <input id="hc-unit" className="input sm" value={unit} placeholder="e.g. rpm" onChange={(e) => setUnit(e.target.value)} />
          </div>
        )}
        {kind === 'snippet' && (
          <div className="field">
            <label htmlFor="hc-text">Text it types</label>
            <input id="hc-text" className="input sm" value={text} placeholder="e.g. pre-warmed medium" onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        <div className="field span-all">
          <label htmlFor="hc-desc">Description (optional)</label>
          <input id="hc-desc" className="input sm" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
      <p className="hint">{HASH_KINDS.find((k) => k.id === kind)?.hint}.</p>
      {name && !validName(name.trim()) && <p className="error">A name starts with a letter and has only letters, numbers, - or _ (up to 24).</p>}
      {taken && <p className="error">You already have #{name.trim()}.</p>}
      <div className="actions tight">
        <button type="button" className="btn primary" disabled={!ok} onClick={add}>
          Add #{name.trim() || 'command'}
        </button>
      </div>
      <p className="hint">Your commands are kept on this device. Text written with them reads the same everywhere, including on the phone.</p>
    </section>
  )
}

function InstrumentSettings({ kind, title }: { kind: InstrumentKind; title: string }) {
  const [list, setList] = useState(() => instruments(kind))
  const [name, setName] = useState('')
  useEffect(() => {
    const again = () => setList(instruments(kind))
    window.addEventListener('axolotl-instruments', again)
    return () => window.removeEventListener('axolotl-instruments', again)
  }, [kind])
  const id = `ins-${kind}`
  return (
    <section className="section" aria-labelledby={id}>
      <h2 className="h2" id={id}>
        {title}
      </h2>
      <p className="hint">Offered in {kind === 'microscope' ? 'Imaging' : 'Incubation'} steps. A new name typed into a step is added here.</p>
      <div className="chips-edit">
        {list.map((x) => (
          <span key={x} className="chip-btn static">
            {x}
            <button type="button" className="iconbtn" aria-label={`Remove ${x}`} onClick={() => setInstruments(kind, list.filter((y) => y !== x))}>
              ×
            </button>
          </span>
        ))}
      </div>
      <form
        className="actions tight"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          setInstruments(kind, [...list, name])
          setName('')
        }}
      >
        <input className="input sm" aria-label={`New ${kind}`} placeholder={kind === 'microscope' ? 'e.g. Zeiss LSM 980' : 'e.g. Incubator 3 (top shelf)'} value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 320 }} />
        <button className="btn sm" type="submit" disabled={!name.trim()}>
          Add
        </button>
      </form>
    </section>
  )
}

const CHAIN_RULES: { key: keyof ChainSettings; label: string; hint: string }[] = [
  {
    key: 'reflow',
    label: 'Update chained calculators',
    hint: 'When a calculator takes a number from one above it, changing the first one recalculates the second, and so on down the protocol.',
  },
  {
    key: 'countFromConditions',
    label: 'Count reactions from the conditions',
    hint: 'A calculator below a Conditions element fills its reactions, PCRs or conditions field with arms × replicates. You can still switch this off per calculator.',
  },
  {
    key: 'suggestVehicle',
    label: 'Suggest a vehicle arm',
    hint: 'When a Conditions element names a solvent such as DMSO or ethanol, a “Vehicle” arm with solvent only is added first. Removing it keeps it gone for that element.',
  },
]

function ChainRuleSettings() {
  const rules = useChainSettings()
  return (
    <section className="section" aria-labelledby="s-chain">
      <h2 className="h2" id="s-chain">
        Chained calculators and conditions
      </h2>
      <p className="hint">What the protocol editor does on its own when calculators are chained or a step runs per condition. Kept on this device.</p>
      <ul className="chain-rules">
        {CHAIN_RULES.map((r) => (
          <li key={r.key}>
            <label className="checkline">
              <input type="checkbox" checked={rules[r.key]} onChange={(e) => setChainSettings({ [r.key]: e.target.checked })} />
              <span>{r.label}</span>
            </label>
            <p className="hint">{r.hint}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
