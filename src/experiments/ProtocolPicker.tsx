import { useEffect, useMemo, useState } from 'react'
import { groupSteps } from '../domain/modules'
import { filterTemplates, sortTemplates, type Template, type TemplateSort, type TemplateState } from '../domain/protocols'
import { stepCost } from '../domain/schedule'
import { formatMinutes } from '../domain/schedule'

// Picking a protocol for an experiment (V2.18.0). A select with forty names
// in it is no way to choose: this is the shelf, with its folders down the
// side, a search, and the length and order you want.

const folderList = (templates: Template[]): string[] => {
  const out = new Set<string>()
  for (const t of templates) {
    const f = t.latest.folder
    if (!f) continue
    const parts = f.split('/')
    for (let i = 1; i <= parts.length; i++) out.add(parts.slice(0, i).join('/'))
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

export function ProtocolPicker({ templates, taken, onPick, onClose }: { templates: Template[]; taken: string[]; onPick: (templateId: string) => void; onClose: () => void }) {
  const [folder, setFolder] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [state, setState] = useState<TemplateState>('all')
  const [sort, setSort] = useState<TemplateSort>('name')

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const shelf = useMemo(() => templates.filter((t) => !t.archived), [templates])
  const folders = useMemo(() => folderList(shelf), [shelf])
  const shown = useMemo(() => sortTemplates(filterTemplates(shelf, { folder, tags: [], search, state }), sort), [shelf, folder, search, state, sort])

  return (
    <>
      <div className="modal-scrim" onClick={onClose} aria-hidden="true" />
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="pick-title">
        <div className="row-between">
          <h2 className="h2" id="pick-title">
            Pick a protocol
          </h2>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="shelf">
          <nav className="shelf-folders" aria-label="Folders">
            <h3 className="h4">Folders</h3>
            <button className={`shelf-folder${folder === null ? ' on' : ''}`} onClick={() => setFolder(null)}>
              All
            </button>
            {folders.map((f) => (
              <button key={f} className={`shelf-folder${folder === f ? ' on' : ''}`} onClick={() => setFolder(f)}>
                {f.split('/').pop()}
              </button>
            ))}
            <button className={`shelf-folder${folder === '' ? ' on' : ''}`} onClick={() => setFolder('')}>
              Not filed
            </button>
          </nav>
          <div className="shelf-main">
            <div className="row-fields">
              <div className="field grow">
                <label className="sr-only" htmlFor="pick-q">
                  Search protocols
                </label>
                <input id="pick-q" className="input" placeholder="Search protocols" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="field">
                <label className="sr-only" htmlFor="pick-state">
                  Which protocols
                </label>
                <select id="pick-state" className="input sm" value={state} onChange={(e) => setState(e.target.value as TemplateState)}>
                  <option value="all">All protocols</option>
                  <option value="ready">Ready to run</option>
                  <option value="draft">Still a draft</option>
                </select>
              </div>
              <div className="field">
                <label className="sr-only" htmlFor="pick-sort">
                  Sort protocols
                </label>
                <select id="pick-sort" className="input sm" value={sort} onChange={(e) => setSort(e.target.value as TemplateSort)}>
                  <option value="name">By name</option>
                  <option value="folder">By folder</option>
                  <option value="steps">Longest first</option>
                  <option value="state">Ready to run first</option>
                </select>
              </div>
            </div>
            <ul className="shelf-list">
              {shown.map((t) => {
                const v = t.runnable ?? t.latest
                const steps = groupSteps(v.modules).length
                // Hands-on plus what the protocol waits for, which is the
                // length a day of the bench actually costs you.
                const cost = stepCost(v.modules)
                const minutes = Math.round(cost.active + cost.timer + cost.wait)
                const already = taken.includes(t.templateId)
                return (
                  <li key={t.templateId}>
                    <button className="shelf-row" disabled={already} onClick={() => onPick(t.templateId)}>
                      <span className="grow">
                        <b>{v.name}</b>
                        <span className="muted small">
                          {' '}
                          v{v.version_no} · {steps} step{steps === 1 ? '' : 's'}
                          {minutes ? ` · ${formatMinutes(minutes)}` : ''}
                        </span>
                      </span>
                      {v.folder && <span className="muted small">{v.folder}</span>}
                      {already ? <span className="tag idle">Already in</span> : t.runnable ? <span className="tag ok">Ready</span> : <span className="tag warn">Draft</span>}
                    </button>
                  </li>
                )
              })}
              {!shown.length && <li className="muted">Nothing on the shelf matches that.</li>}
            </ul>
          </div>
        </div>
      </div>
    </>
  )
}
