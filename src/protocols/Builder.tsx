import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { cloneModule, insertAt, MODULE_INFO, moduleInfo, moduleSummary, moveItem, newModule, type Module, type ModuleType } from '../domain/modules'
import { normaliseFolder, parseTags, versionRow, type ProtocolVersion } from '../domain/protocols'
import { errorText } from '../lib/useAction'
import { useStorage } from '../storage/StorageProvider'
import { ModuleEditor } from './ModuleEditor'
import { TypeMark } from './ModuleView'

// The drag-and-drop builder for a draft protocol version.
//
//   Palette → canvas: drag a module type onto the list (or click it to add at the end).
//   Reorder: drag a card by its handle, or use ↑ ↓ (keyboard friendly).
//
// Edits stay in local state and are saved to the folder shortly after you stop
// typing, so a file is not rewritten on every key press.

const SAVE_AFTER_MS = 600
const DND_TYPE = 'application/x-axolotl-module'

type Drag = { kind: 'new'; type: ModuleType } | { kind: 'move'; index: number }

export function Builder({ version, folders, onlyVersion, onDiscarded }: { version: ProtocolVersion; folders: string[]; onlyVersion: boolean; onDiscarded?: () => void }) {
  const { storage } = useStorage()
  const [draft, setDraft] = useState(version)
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => new Set(version.modules.length <= 3 ? version.modules.map((m) => m.id) : []))
  const [tagsText, setTagsText] = useState(version.tags.join(', '))
  const [dropAt, setDropAt] = useState<number | null>(null)
  const drag = useRef<Drag | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(draft)
  latest.current = draft

  // A different version opened: start from it.
  useEffect(() => {
    setDraft(version)
    setTagsText(version.tags.join(', '))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version.id])

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = undefined
    setSaveState('saving')
    try {
      await storage.save('protocol_versions', versionRow(latest.current))
      setSaveState('saved')
      setError(null)
    } catch (e) {
      setSaveState('error')
      setError(errorText(e))
    }
  }, [storage])

  /** Saves a final state now, cancelling any pending autosave (so it can't undo a lock or discard). */
  const finish = async (final: ProtocolVersion) => {
    clearTimeout(timer.current)
    timer.current = undefined
    latest.current = final
    setSaveState('saving')
    try {
      await storage.save('protocol_versions', versionRow(final))
      setSaveState('saved')
      return true
    } catch (e) {
      setSaveState('error')
      setError(errorText(e))
      return false
    }
  }
  const lock = () => {
    const v = latest.current
    if (!confirm(`Lock v${v.version_no}?\n\nA locked version can never change, so every run records exactly what was done. To change it later you make v${v.version_no + 1}.`)) return
    void finish({ ...v, name: v.name.trim() || 'Untitled protocol', folder: normaliseFolder(v.folder), locked: true })
  }
  const discard = () => {
    const v = latest.current
    if (!confirm(onlyVersion ? `Delete the protocol “${v.name}”?` : `Throw away the v${v.version_no} draft? v${v.version_no - 1} stays as it is.`)) return
    void finish({ ...v, deleted_at: new Date().toISOString() }).then((ok) => ok && onDiscarded?.())
  }

  // Save anything pending when leaving the builder.
  useEffect(
    () => () => {
      if (timer.current) void flush()
    },
    [flush],
  )

  const update = (next: ProtocolVersion) => {
    setDraft(next)
    setSaveState('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }
  const setModules = (modules: Module[]) => update({ ...latest.current, modules })

  const add = (type: ModuleType, at = latest.current.modules.length) => {
    const m = newModule(type)
    setModules(insertAt(latest.current.modules, at, m))
    setOpen((s) => new Set(s).add(m.id))
  }
  const change = (m: Module) => setModules(latest.current.modules.map((x) => (x.id === m.id ? m : x)))
  const remove = (id: string) => setModules(latest.current.modules.filter((x) => x.id !== id))
  const duplicate = (i: number) => {
    const c = cloneModule(latest.current.modules[i])
    setModules(insertAt(latest.current.modules, i + 1, c))
    setOpen((s) => new Set(s).add(c.id))
  }
  const move = (from: number, to: number) => setModules(moveItem(latest.current.modules, from, to))
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // ---------------------------------------------------------- drag and drop

  const startDrag = (e: DragEvent, d: Drag, image?: HTMLElement | null) => {
    drag.current = d
    e.dataTransfer.effectAllowed = d.kind === 'new' ? 'copy' : 'move'
    e.dataTransfer.setData(DND_TYPE, JSON.stringify(d))
    e.dataTransfer.setData('text/plain', d.kind === 'new' ? moduleInfo(d.type).label : 'module')
    if (image) e.dataTransfer.setDragImage(image, 24, 20)
  }
  const endDrag = () => {
    drag.current = null
    setDropAt(null)
  }
  const overCard = (e: DragEvent<HTMLElement>, i: number) => {
    if (!drag.current) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    setDropAt(e.clientY < r.top + r.height / 2 ? i : i + 1)
  }
  const drop = (e: DragEvent, at: number | null) => {
    e.preventDefault()
    let d = drag.current
    if (!d) {
      try {
        d = JSON.parse(e.dataTransfer.getData(DND_TYPE)) as Drag
      } catch {
        d = null
      }
    }
    const target = at ?? latest.current.modules.length
    if (d?.kind === 'new') add(d.type, target)
    else if (d?.kind === 'move') move(d.index, target)
    endDrag()
  }

  const folderId = `folders-${draft.id}`
  return (
    <div className="builder">
      <aside className="palette" aria-label="Modules">
        <div className="eyebrow">Modules · drag or click</div>
        {MODULE_INFO.map((info) => (
          <button
            key={info.type}
            type="button"
            className="pal-item"
            draggable
            onDragStart={(e) => startDrag(e, { kind: 'new', type: info.type })}
            onDragEnd={endDrag}
            onClick={() => add(info.type)}
            aria-label={`Add ${info.label}`}
          >
            <span className="kmark" style={{ background: info.colour }} aria-hidden="true" />
            <span>
              <strong>{info.label}</strong>
              <small>{info.hint}</small>
            </span>
          </button>
        ))}
      </aside>

      <div className="canvas">
        <div className="meta-grid">
          <div className="field span-all">
            <label htmlFor="b-name">Protocol name</label>
            <input id="b-name" className="input" value={draft.name} onChange={(e) => update({ ...draft, name: e.target.value })} onBlur={() => !draft.name.trim() && update({ ...draft, name: 'Untitled protocol' })} />
          </div>
          <div className="field">
            <label htmlFor="b-folder">Folder</label>
            <input id="b-folder" className="input sm" list={folderId} placeholder="e.g. Cloning/PCR" value={draft.folder ?? ''} onChange={(e) => update({ ...draft, folder: e.target.value })} onBlur={() => update({ ...latest.current, folder: normaliseFolder(latest.current.folder) })} />
            <datalist id={folderId}>
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="b-tags">Tags, separated by commas</label>
            <input id="b-tags" className="input sm" placeholder="pcr, q5" value={tagsText} onChange={(e) => (setTagsText(e.target.value), update({ ...draft, tags: parseTags(e.target.value) }))} />
          </div>
        </div>

        <div className="canvas-head">
          <span className="eyebrow">
            v{draft.version_no} draft · {draft.modules.length} module{draft.modules.length === 1 ? '' : 's'}
          </span>
          <span className={`tag ${saveState === 'error' ? 'warn' : saveState === 'saved' ? 'ok' : 'live'}`} role="status">
            {saveState === 'saved' ? 'Saved to folder' : saveState === 'error' ? 'Not saved' : 'Saving…'}
          </span>
          {draft.modules.length > 0 && (
            <span className="actions tight" style={{ paddingTop: 0 }}>
              <button type="button" className="linkbtn" onClick={() => setOpen(new Set(draft.modules.map((m) => m.id)))}>
                Expand all
              </button>
              <button type="button" className="linkbtn" onClick={() => setOpen(new Set())}>
                Collapse all
              </button>
            </span>
          )}
          <span className="actions tight" style={{ marginLeft: 'auto', paddingTop: 0 }}>
            <button type="button" className="btn" onClick={discard}>
              {onlyVersion ? 'Delete' : 'Discard draft'}
            </button>
            <button type="button" className="btn dark" onClick={lock} disabled={draft.modules.length === 0} title={draft.modules.length === 0 ? 'Add at least one module first' : undefined}>
              Lock v{draft.version_no}
            </button>
          </span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}

        <ol className="mlist" aria-label="Protocol steps" onDragOver={(e) => drag.current && e.preventDefault()} onDrop={(e) => drop(e, dropAt)}>
          {draft.modules.map((m, i) => {
            const info = moduleInfo(m.type)
            const isOpen = open.has(m.id)
            return (
              <li
                key={m.id}
                id={`card-${m.id}`}
                className={`mcard${m.type === 'day' ? ' day' : ''}${dropAt === i ? ' drop-before' : ''}${dropAt === i + 1 && i === draft.modules.length - 1 ? ' drop-after' : ''}`}
                onDragOver={(e) => overCard(e, i)}
                onDrop={(e) => {
                  e.stopPropagation()
                  drop(e, dropAt ?? i)
                }}
                style={{ ['--k' as string]: info.colour }}
              >
                <div className="mcard-head">
                  <span
                    className="handle"
                    draggable
                    onDragStart={(e) => startDrag(e, { kind: 'move', index: i }, document.getElementById(`card-${m.id}`))}
                    onDragEnd={endDrag}
                    title="Drag to move"
                    aria-hidden="true"
                  >
                    ⋮⋮
                  </span>
                  <span className="num step-no">{i + 1}</span>
                  <TypeMark type={m.type} />
                  <button type="button" className="mcard-title" onClick={() => toggle(m.id)} aria-expanded={isOpen}>
                    <span className="eyebrow">{info.label}</span>
                    <span className="ellipsis">{moduleSummary(m)}</span>
                  </button>
                  <span className="mcard-tools">
                    <button type="button" className="iconbtn" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                      ↑
                    </button>
                    <button type="button" className="iconbtn" aria-label={`Move step ${i + 1} down`} disabled={i === draft.modules.length - 1} onClick={() => move(i, i + 2)}>
                      ↓
                    </button>
                    <button type="button" className="iconbtn" aria-label={`Duplicate step ${i + 1}`} onClick={() => duplicate(i)}>
                      ⧉
                    </button>
                    <button type="button" className="iconbtn" aria-label={`Delete step ${i + 1}`} onClick={() => remove(m.id)}>
                      ×
                    </button>
                  </span>
                </div>
                {isOpen && (
                  <div className="mcard-body">
                    <ModuleEditor m={m} onChange={change} />
                  </div>
                )}
              </li>
            )
          })}
          <li
            className={`mdrop${dropAt === draft.modules.length ? ' on' : ''}${draft.modules.length === 0 ? ' big' : ''}`}
            onDragOver={(e) => {
              if (!drag.current) return
              e.preventDefault()
              setDropAt(latest.current.modules.length)
            }}
          >
            {draft.modules.length === 0 ? 'Drag modules here, or click one on the left' : 'Drop here to add at the end'}
          </li>
        </ol>
      </div>
    </div>
  )
}
