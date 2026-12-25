import { useState, type ReactNode } from 'react'
import { allKeywords, PAPER_STATUSES, PAPER_TYPES, parseKeywords, RELEVANCES, UNFILED, type FolderNode, type Paper, type PaperStatus, type PaperType, type Relevance } from '../domain/papers'
import { Drop } from './Drop'

// What can be done to several papers at once (V2.36.0). It takes the place of
// the views above the table while anything is ticked.

/** What a change does to one paper. Nothing, when it is that way already. */
export type PaperChange = (p: Paper) => Partial<Paper> | null

export function BulkBar({
  papers,
  shown,
  known,
  tree,
  folder,
  canWrite,
  busy,
  exports,
  onAll,
  onClear,
  onChange,
  onDelete,
}: {
  /** The ones that are ticked. */
  papers: Paper[]
  /** How many the table shows. */
  shown: number
  /** Every tag in the library, to choose from while typing. */
  known: string[]
  tree: FolderNode[]
  /** The folder that is open, if one is. */
  folder: FolderNode | null
  canWrite: boolean
  busy: boolean
  exports: ReactNode
  onAll: () => void
  onClear: () => void
  onChange: (done: string, change: PaperChange) => void
  onDelete: () => void
}) {
  const [to, setTo] = useState('')
  const [tag, setTag] = useState('')
  const some = papers.length === 1 ? '1 paper' : `${papers.length} papers`
  const nameOf = (id: string) => tree.find((n) => n.id === id)?.name ?? ''
  const tags = allKeywords(papers)
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))
  const pick = <T extends string>(name: string, options: readonly { id: T; label: string }[], none: string | null, apply: (v: T | null) => void) => (
    <select className="input sm" aria-label={`${name} of the ticked papers`} value="" onChange={(e) => e.target.value && apply(e.target.value === '-' ? null : (e.target.value as T))}>
      <option value="">{name}…</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
      {none && <option value="-">{none}</option>}
    </select>
  )

  return (
    <div className="pbulk" role="group" aria-label="Ticked papers">
      <strong role="status">{some} selected</strong>
      {papers.length < shown && (
        <button className="linkbtn" onClick={onAll}>
          Select all {shown}
        </button>
      )}
      <button className="linkbtn" onClick={onClear}>
        Clear
      </button>
      <div className="actions tight">
        {canWrite && (
          <>
            <Drop name="Folder" disabled={busy}>
              {(close) => (
                <>
                  <select className="input sm" aria-label="Folder for the ticked papers" value={to} onChange={(e) => setTo(e.target.value)}>
                    <option value="">Choose a folder…</option>
                    {tree.map((n) => (
                      <option key={n.id} value={n.id}>
                        {`${'\u00a0\u00a0'.repeat(n.depth)}${n.name}`}
                      </option>
                    ))}
                    <option value={UNFILED}>No folder (Unfiled)</option>
                  </select>
                  <div className="actions tight">
                    <button
                      className="btn sm primary"
                      disabled={!to}
                      onClick={() => {
                        const folders = to === UNFILED ? [] : [to]
                        onChange(to === UNFILED ? `${some} taken out of all folders` : `${some} moved to ${nameOf(to)}`, (p) => (same(p.folders, folders) ? null : { folders }))
                        close()
                      }}
                    >
                      Move
                    </button>
                    <button
                      className="btn sm"
                      disabled={!to || to === UNFILED}
                      onClick={() => {
                        onChange(`${some} added to ${nameOf(to)}`, (p) => (p.folders.includes(to) ? null : { folders: [...p.folders, to] }))
                        close()
                      }}
                    >
                      Also add
                    </button>
                  </div>
                  <p className="hint">Move takes them out of the folders they are in. Also add keeps those.</p>
                  {folder && papers.some((p) => p.folders.includes(folder.id)) && (
                    <button
                      className="linkbtn"
                      onClick={() => {
                        onChange(`${some} taken out of ${folder.name}`, (p) => (p.folders.includes(folder.id) ? { folders: p.folders.filter((f) => f !== folder.id) } : null))
                        close()
                      }}
                    >
                      Take out of {folder.name}
                    </button>
                  )}
                </>
              )}
            </Drop>
            <Drop name="Tags" disabled={busy}>
              {() => (
                <>
                  <form
                    className="pbulk-tag"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const add = parseKeywords(tag)
                      if (!add.length) return
                      setTag('')
                      onChange(`${add.join(', ')} added to ${some}`, (p) => {
                        const next = parseKeywords([...p.keywords, ...add].join(';'))
                        return next.length === p.keywords.length ? null : { keywords: next }
                      })
                    }}
                  >
                    <input className="input sm keepcase" aria-label="Tag for the ticked papers" placeholder="Add a tag" list="bulk-tags" autoFocus value={tag} onChange={(e) => setTag(e.target.value)} />
                    <datalist id="bulk-tags">
                      {known.map((k) => (
                        <option key={k} value={k} />
                      ))}
                    </datalist>
                    <button className="btn sm" disabled={!tag.trim()}>
                      Add
                    </button>
                  </form>
                  {tags.length > 0 && (
                    <>
                      <div className="plabel">Remove a tag</div>
                      <div className="pchips pbulk-tags">
                        {tags.map((k) => (
                          <span className="pchip" key={k}>
                            {k}
                            <button aria-label={`Remove ${k} from the ticked papers`} onClick={() => onChange(`${k} removed from ${some}`, (p) => (p.keywords.includes(k) ? { keywords: p.keywords.filter((x) => x !== k) } : null))}>
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </Drop>
            <Drop name="Set" disabled={busy}>
              {(close) => (
                <>
                  {pick<Relevance>('Relevance', RELEVANCES, 'None', (relevance) => (onChange(`Relevance set for ${some}`, (p) => (p.relevance === relevance ? null : { relevance })), close()))}
                  {pick<PaperStatus>('Status', PAPER_STATUSES, null, (status) => (onChange(`Status set for ${some}`, (p) => (!status || p.status === status ? null : { status })), close()))}
                  {pick<PaperType>('Type', PAPER_TYPES, null, (type) => (onChange(`Type set for ${some}`, (p) => (!type || p.type === type ? null : { type })), close()))}
                </>
              )}
            </Drop>
          </>
        )}
        {exports}
        {canWrite && (
          <button className="btn sm quiet-danger" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
    </div>
  )
}
