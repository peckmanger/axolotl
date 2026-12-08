import { useMemo, useRef, useState } from 'react'
import { enzymeNotation, isBuiltIn, parseEnzymeLine, parseEnzymeList, saveEnzymes, storedEnzymes, validEnzyme } from '../domain/enzymeStore'
import { ENZYMES, type Enzyme } from '../domain/enzymes'
import { useEnzymes } from '../plasmids/useEnzymes'

// Settings → Restriction enzymes. The built-in bench set is here to be
// switched off (a map is noise when it offers enzymes nobody owns), and your
// own go in either one at a time or as a pasted list.
//
// Three notations are accepted, which between them cover REBASE, NEB's own
// pages and a spreadsheet:  G^AATT_C  ·  GGTCTC(1/5)  ·  SapI,GCTCTTC,8,11

export function EnzymeSettings() {
  const enzymes = useEnzymes()
  const [find, setFind] = useState('')
  const [said, setSaid] = useState<string | null>(null)
  const stored = storedEnzymes()

  const q = find.trim().toLowerCase()
  const shown = useMemo(() => {
    const hidden = new Set(stored.hidden.map((n) => n.toLowerCase()))
    const mine = new Map(stored.custom.map((e) => [e.name.toLowerCase(), e]))
    const all: { e: Enzyme; own: boolean; off: boolean }[] = [
      ...ENZYMES.filter((b) => !mine.has(b.name.toLowerCase())).map((e) => ({ e, own: false, off: hidden.has(e.name.toLowerCase()) })),
      ...stored.custom.map((e) => ({ e, own: true, off: false })),
    ].sort((a, b) => a.e.name.localeCompare(b.e.name))
    return all.filter((x) => !q || x.e.name.toLowerCase().includes(q) || x.e.site.toLowerCase().includes(q))
  }, [stored, q])

  const setHidden = (name: string, off: boolean) =>
    saveEnzymes({ ...stored, hidden: off ? [...stored.hidden, name] : stored.hidden.filter((n) => n.toLowerCase() !== name.toLowerCase()) })

  const remove = (name: string) => {
    if (!confirm(`Remove ${name} from the repository?`)) return
    saveEnzymes({ ...stored, custom: stored.custom.filter((e) => e.name.toLowerCase() !== name.toLowerCase()) })
    setSaid(`${name} removed.`)
  }

  return (
    <>
      <section className="section" aria-labelledby="s-enz">
        <h2 className="h2" id="s-enz">
          Restriction enzymes
        </h2>
        <p className="hint">
          {enzymes.length} enzymes are offered on a plasmid map: {ENZYMES.length - stored.hidden.length} of the built-in bench set and {stored.custom.length} of your own. They
          are kept on this device, like the ladders and the incubators.
        </p>
        {said && (
          <p className="notice" role="status">
            {said}
          </p>
        )}
        <AddEnzyme onAdded={(e) => setSaid(`${e.name} added: ${enzymeNotation(e)}.`)} />
        <ImportEnzymes onDone={setSaid} />
      </section>

      <section className="section" aria-labelledby="s-enz-list">
        <h2 className="h2" id="s-enz-list">
          The repository
        </h2>
        <div className="field">
          <label htmlFor="se-find">Search</label>
          <input id="se-find" className="input" value={find} placeholder="Name or site" onChange={(e) => setFind(e.target.value)} />
        </div>
        <table className="tbl enzymes">
          <thead>
            <tr>
              <th>Enzyme</th>
              <th>Site</th>
              <th>Ends</th>
              <th>Where from</th>
              <th>Offered</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ e, own, off }) => (
              <tr key={e.name}>
                <td className="keepcase">{e.name}</td>
                <td className="mono">{enzymeNotation(e)}</td>
                <td>{e.group === 'blunt' ? 'blunt' : `${e.group} overhang`}</td>
                <td>{own ? (isBuiltIn(e.name) ? 'yours, replacing the built-in one' : 'yours') : 'built in'}</td>
                <td>
                  {own ? (
                    <button className="btn" onClick={() => remove(e.name)}>
                      Remove
                    </button>
                  ) : (
                    <label className="checkline">
                      <input type="checkbox" checked={!off} aria-label={`Offer ${e.name}`} onChange={(ev) => setHidden(e.name, !ev.target.checked)} />
                      <span className="muted">{off ? 'hidden' : 'yes'}</span>
                    </label>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="hint">Nothing matches.</p>}
      </section>
    </>
  )
}

/** The form for one enzyme. Also used from the plasmid editor's own panel. */
export function AddEnzyme({ onAdded }: { onAdded: (e: Enzyme) => void }) {
  const [name, setName] = useState('')
  const [site, setSite] = useState('')
  const parsed = name.trim() && site.trim() ? parseEnzymeLine(`${name.trim()} ${site.trim()}`) : null
  const add = () => {
    if (!parsed || !validEnzyme(parsed)) return
    const stored = storedEnzymes()
    saveEnzymes({ ...stored, custom: [...stored.custom.filter((e) => e.name.toLowerCase() !== parsed.name.toLowerCase()), parsed] })
    onAdded(parsed)
    setName('')
    setSite('')
  }
  return (
    <div className="stack">
      <div className="row-fields">
        <div className="field">
          <label htmlFor="se-name">Name</label>
          <input id="se-name" className="input keepcase" value={name} placeholder="SapI" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="se-site">Site, with the cuts marked</label>
          <input id="se-site" className="input mono" value={site} placeholder="G^AATT_C" onChange={(e) => setSite(e.target.value)} />
          <p className="hint">
            <code>^</code> is the cut on the strand written out, <code>_</code> the one on the other strand. With only <code>^</code> given, the other cut is its mirror image.
            NEB's <code>GGTCTC(1/5)</code> works too.
          </p>
        </div>
      </div>
      {name.trim() && site.trim() && (
        <p className={parsed ? 'hint' : 'error'} role={parsed ? undefined : 'alert'}>
          {parsed
            ? `${parsed.name} cuts the top strand after base ${parsed.top} of ${parsed.site} and the bottom after ${parsed.bottom}: ${
                parsed.group === 'blunt' ? 'blunt ends' : `a ${Math.abs(parsed.bottom - parsed.top)}-base ${parsed.group} overhang`
              }.`
            : 'That site cannot be read. Mark the cut with ^ (and _ for the other strand), or write it as GGTCTC(1/5).'}
        </p>
      )}
      <div className="actions">
        <button className="btn primary" disabled={!parsed} onClick={add}>
          Add the enzyme
        </button>
      </div>
    </div>
  )
}

function ImportEnzymes({ onDone }: { onDone: (message: string) => void }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const result = useMemo(() => (text.trim() ? parseEnzymeList(text) : null), [text])

  const take = (source: string) => {
    const { enzymes, skipped } = parseEnzymeList(source)
    if (!enzymes.length) {
      onDone(`Nothing could be read out of that list${skipped.length ? `: ${skipped.length} line${skipped.length === 1 ? '' : 's'} skipped` : ''}.`)
      return
    }
    const stored = storedEnzymes()
    const names = new Set(enzymes.map((e) => e.name.toLowerCase()))
    saveEnzymes({ ...stored, custom: [...stored.custom.filter((e) => !names.has(e.name.toLowerCase())), ...enzymes] })
    setText('')
    setOpen(false)
    onDone(`${enzymes.length} enzyme${enzymes.length === 1 ? '' : 's'} imported${skipped.length ? `, ${skipped.length} line${skipped.length === 1 ? '' : 's'} skipped` : ''}.`)
  }

  return (
    <div className="stack">
      <div className="actions">
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          Import a list
        </button>
        <label className="btn" style={{ cursor: 'pointer' }}>
          From a file
          <input
            ref={input}
            type="file"
            accept=".txt,.csv,.tsv,.list"
            aria-label="Import an enzyme list from a file"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              void file.text().then((t) => {
                if (input.current) input.current.value = ''
                take(t)
              })
            }}
          />
        </label>
      </div>
      {open && (
        <div className="field">
          <label htmlFor="se-paste">One enzyme a line</label>
          <textarea
            id="se-paste"
            className="input mono"
            rows={6}
            value={text}
            placeholder={'EcoRI  G^AATT_C\nBsaI   GGTCTC(1/5)\nSapI,GCTCTTC,8,11'}
            onChange={(e) => setText(e.target.value)}
          />
          {result && (
            <p className="hint">
              {result.enzymes.length} read{result.skipped.length ? `, ${result.skipped.length} skipped (${result.skipped.slice(0, 3).join(', ')}${result.skipped.length > 3 ? '…' : ''})` : ''}.
            </p>
          )}
          <div className="actions">
            <button className="btn primary" disabled={!result?.enzymes.length} onClick={() => take(text)}>
              Import {result?.enzymes.length ? `${result.enzymes.length} enzymes` : ''}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
