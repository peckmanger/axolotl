import { CITATION_STYLES, PAPER_COLUMNS, PAPER_SETTINGS_DEFAULTS, type CitationStyle } from '../domain/papers'
import { moveItem } from '../domain/modules'
import { usePaperSettings } from '../papers/usePapers'

// Settings → Papers (V2.31.0): the table, the views, the labels annotations
// carry, the citation style, and whether anything is looked up online.

const Move = ({ name, at, last, onMove }: { name: string; at: number; last: number; onMove: (to: number) => void }) => (
  <span className="actions tight">
    <button type="button" className="btn sm" aria-label={`Move ${name} up`} disabled={at === 0} onClick={() => onMove(at - 1)}>
      ↑
    </button>
    <button type="button" className="btn sm" aria-label={`Move ${name} down`} disabled={at === last} onClick={() => onMove(at + 1)}>
      ↓
    </button>
  </span>
)

export function PaperSettings() {
  const [s, change] = usePaperSettings()
  const spare = ['#ffd0a8', '#d9c8ff', '#bdeef0', '#e3e3e3', '#f3b6b0', '#d7e8a0']
  return (
    <section className="section" aria-labelledby="s-papers">
      <h2 className="h2" id="s-papers">
        Papers
      </h2>

      <h3 className="plabel">Columns in the table</h3>
      <ul className="pset">
        {s.columns.map((c, i) => {
          const col = PAPER_COLUMNS.find((x) => x.id === c.id)!
          return (
            <li key={c.id}>
              <label className="checkline grow">
                <input type="checkbox" checked={c.shown} disabled={c.id === 'title'} onChange={(e) => change({ columns: s.columns.map((x) => (x.id === c.id ? { ...x, shown: e.target.checked } : x)) })} />
                <span>
                  {col.label} {col.hint && <small className="muted">{col.hint}</small>}
                </span>
              </label>
              {c.id !== 'file' && <Move name={col.label} at={i} last={s.columns.length - 1} onMove={(to) => change({ columns: moveItem(s.columns, i, to) })} />}
            </li>
          )
        })}
      </ul>

      <h3 className="plabel">Views above the table</h3>
      <ul className="pset">
        {s.views.map((v, i) => (
          <li key={v.id}>
            <label className="checkline grow">
              <input type="checkbox" checked={v.shown} disabled={v.id === 'all'} aria-label={`Show the view ${v.name}`} onChange={(e) => change({ views: s.views.map((x) => (x.id === v.id ? { ...x, shown: e.target.checked } : x)) })} />
              {v.builtIn ? (
                <span>{v.name}</span>
              ) : (
                <input className="input sm keepcase" aria-label="Name of the view" value={v.name} onChange={(e) => change({ views: s.views.map((x) => (x.id === v.id ? { ...x, name: e.target.value } : x)) })} />
              )}
            </label>
            {!v.builtIn && (
              <button type="button" className="btn sm quiet-danger" onClick={() => confirm(`Delete the view “${v.name}”? No paper is deleted.`) && change({ views: s.views.filter((x) => x.id !== v.id) })}>
                Delete
              </button>
            )}
            <Move name={v.name} at={i} last={s.views.length - 1} onMove={(to) => change({ views: moveItem(s.views, i, to) })} />
          </li>
        ))}
      </ul>
      <p className="hint">To make a view, filter the table the way you want it and choose “Save as view” above it.</p>

      <h3 className="plabel">Labels for annotations</h3>
      <ul className="pset">
        {s.labels.map((l, i) => (
          <li key={l.id}>
            <input type="color" aria-label={`Colour of ${l.name}`} value={l.colour} onChange={(e) => change({ labels: s.labels.map((x) => (x.id === l.id ? { ...x, colour: e.target.value } : x)) })} />
            <input className="input sm keepcase grow" aria-label={`Name of label ${i + 1}`} value={l.name} onChange={(e) => change({ labels: s.labels.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)) })} />
            <button type="button" className="btn sm quiet-danger" disabled={s.labels.length === 1} onClick={() => confirm(`Remove the label “${l.name}”? Annotations that carry it stay, in their colour.`) && change({ labels: s.labels.filter((x) => x.id !== l.id) })}>
              Remove
            </button>
            <Move name={l.name} at={i} last={s.labels.length - 1} onMove={(to) => change({ labels: moveItem(s.labels, i, to) })} />
          </li>
        ))}
      </ul>
      <div className="actions tight">
        <button type="button" className="btn sm" onClick={() => change({ labels: [...s.labels, { id: crypto.randomUUID(), name: 'New label', colour: spare.find((c) => !s.labels.some((l) => l.colour === c)) ?? spare[0] }] })}>
          Add a label
        </button>
      </div>
      <p className="hint">Pale colours read best over print. A new colour applies to what you mark from now on; annotations you already made keep theirs.</p>

      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="paper-style">Citation style</label>
        <select id="paper-style" className="input sm" value={s.style} onChange={(e) => change({ style: e.target.value as CitationStyle })}>
          {CITATION_STYLES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <p className="hint">Used by Copy citation, reference lists and everything you send to a protocol, an experiment or a note.</p>
      </div>

      <label className="checkline">
        <input type="checkbox" checked={s.lookup} onChange={(e) => change({ lookup: e.target.checked })} />
        <span>Look papers up online when I add them</span>
      </label>
      <p className="hint">
        Sends the DOI, the PubMed number or the citation you pasted to Crossref and Europe PMC, and nothing else: no PDF, no name, no annotation. With this off, a paper gets only what the text or file you add says.
      </p>
      <label className="checkline">
        <input type="checkbox" checked={s.links} onChange={(e) => change({ links: e.target.checked })} />
        <span>Links inside a PDF can be clicked</span>
      </label>
      <p className="hint">A figure or a reference opens in a new tab at its place in the paper, a web link in the browser. This works where the publisher put links in the PDF; many older ones have none.</p>
      <p className="hint">Papers, PDFs and annotations stay in the folder papers in your lab book folder. They are never sent to the cloud, and the phone does not show them.</p>
      <div className="actions">
        <button className="btn" type="button" disabled={JSON.stringify(s) === JSON.stringify(PAPER_SETTINGS_DEFAULTS)} onClick={() => confirm('Reset the columns, labels and style? Views you made are removed; papers and annotations stay.') && change(PAPER_SETTINGS_DEFAULTS)}>
          Reset to defaults
        </button>
      </div>
    </section>
  )
}
