import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { useShown } from '../lib/useShown'
import { CALC_KINDS, cloneModule, dnaSectionOf, ensureDnaUsed, groupSteps, hoistDnaHead, insertAt, isDnaHead, joinStepAbove, keyForDrop, MODULE_INFO, moduleInfo, PALETTE_GROUPS, type CalcKind, moduleSummary, newModule, nextDayMarker, normaliseSteps, splitStepAt, type Module, type ModuleType } from '../domain/modules'
import { normaliseFolder, parseTags, versionRow, type ProtocolVersion } from '../domain/protocols'
import { errorText } from '../lib/useAction'
import { useStorage } from '../storage/StorageProvider'
import { ModuleEditor } from './ModuleEditor'
import { calcTarget, onAnyCalcAnswer, takeCalcAnswer, type CalcAnswer } from '../calc/link'
import { TypeMark } from './ModuleView'
import { HashScopeProvider } from './HashInput'
import { useDnaProducts } from '../dna/useDna'
import { ProtocolModules } from './Conditions'
import { DnaUsedEditor } from './DnaUsed'
import { reflow } from '../calc/chain'
import { chainSettings } from '../domain/chainRules'
import { ProtocolTimeline, type TimelineEdit } from '../plan/Timeline'
import { formatMinutes, keepProtocolStart, parseMinutes, setProtocolStart, stepCost, type TimelineItem } from '../domain/schedule'

// The drag-and-drop builder for a draft protocol version.
//
//   Palette → canvas: drag a module type onto the list (or click it to add at the end).
//   Reorder: drag a card by its handle, or use ↑ ↓ (keyboard friendly).
//
// Edits stay in local state and are saved to the folder shortly after you stop
// typing, so a file is not rewritten on every key press.

const SAVE_AFTER_MS = 600
const DND_TYPE = 'application/x-axolotl-module'

type Drag = { kind: 'new'; type: ModuleType; calc?: CalcKind } | { kind: 'move'; index: number }

export function Builder({ version, folders, onlyVersion, onDiscarded }: { version: ProtocolVersion; folders: string[]; onlyVersion: boolean; onDiscarded?: () => void }) {
  const { storage } = useStorage()
  const [draft, setDraft] = useState(version)
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => new Set(version.modules.length <= 3 ? version.modules.map((m) => m.id) : []))
  const [tagsText, setTagsText] = useState(version.tags.join(', '))
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [dropKey, setDropKey] = useState<string | null>(null)
  const drag = useRef<Drag | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(draft)
  latest.current = draft

  // A different version opened: start from it. Not on the first render: the
  // draft already starts from `version`, and resetting it here would throw away
  // anything collected while the builder mounted, such as a calculator's
  // answer waiting for it (the V2.0.1 "calculator values never saved" bug).
  const shownId = useRef(version.id)
  useEffect(() => {
    if (shownId.current === version.id) return
    shownId.current = version.id
    setDraft(version)
    setTagsText(version.tags.join(', '))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version.id])

  const shown = useShown()
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (shown.current) setSaveState('saving')
    try {
      await storage.save('protocol_versions', versionRow(latest.current))
      if (!shown.current) return
      setSaveState('saved')
      setError(null)
    } catch (e) {
      if (!shown.current) return
      setSaveState('error')
      setError(errorText(e))
    }
  }, [storage, shown])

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
    // Known at once, not only after the next render: a save that runs before
    // then (leaving the builder straight after a change) must save this.
    latest.current = next
    setDraft(next)
    setSaveState('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }
  // Chained calculators and condition counts follow whatever changed upstream.
  const setModules = (modules: Module[]) => {
    const rules = chainSettings()
    // The DNA section and its entries are kept at the head of the list, so the
    // steps below are only ever the steps (V2.25.0), and the section appears
    // by itself as soon as the protocol works on DNA at all.
    const ordered = hoistDnaHead(ensureDnaUsed(modules))
    update({ ...latest.current, modules: keepProtocolStart(normaliseSteps(reflow(ordered, { reflow: rules.reflow, countFromConditions: rules.countFromConditions }))) })
  }
  const mods = () => latest.current.modules

  /** Adds a module before position `at`. It joins a step when given its key, or when dropped inside one. */
  const add = (type: ModuleType, at = mods().length, key?: string, calc?: CalcKind) => {
    const m = newModule(type)
    if (m.type === 'day') Object.assign(m, nextDayMarker(mods()))
    if (m.type === 'calculator' && calc) m.calc = calc
    const k = type === 'day' ? undefined : (key ?? keyForDrop(mods(), at))
    if (k) m.step = k
    setModules(insertAt(mods(), at, m))
    setOpen((s) => new Set(s).add(m.id))
  }
  const change = (m: Module) => setModules(mods().map((x) => (x.id === m.id ? m : x)))

  // Calculator answers. "Use these numbers" in a calculator tab leaves the
  // answer for this protocol; it is taken here for every calculator step,
  // open card or not, and saved with the protocol like any other edit.
  const takeAnswer = useRef<(target: string, a: CalcAnswer) => void>(() => undefined)
  takeAnswer.current = (target, a) => {
    if (latest.current.locked) return
    const m = mods().find((x) => x.type === 'calculator' && calcTarget(x.id) === target)
    if (!m || m.type !== 'calculator') return
    change({ ...m, calc: a.calc, inputs: a.inputs, result: a })
    setOpen((s) => new Set(s).add(m.id))
  }
  useEffect(() => {
    for (const m of latest.current.modules) {
      if (m.type !== 'calculator') continue
      const a = takeCalcAnswer(calcTarget(m.id))
      if (a) takeAnswer.current(calcTarget(m.id), a)
    }
    return onAnyCalcAnswer(
      (target) => latest.current.modules.some((x) => x.type === 'calculator' && calcTarget(x.id) === target),
      (target, a) => takeAnswer.current(target, a),
    )
  }, [version.id])
  const remove = (id: string) =>
    setModules(
      mods()
        .filter((x) => x.id !== id)
        // A step that pointed at a DNA entry that has gone keeps its own
        // settings but loses the sequence, rather than pointing at nothing.
        .map((x) => ((x.type === 'pcr' || x.type === 'digest') && x.templateModule === id ? { ...x, templateModule: undefined } : x)),
    )
  const duplicate = (i: number) => {
    const c = cloneModule(mods()[i])
    delete c.dayStart
    delete c.shiftMinutes
    setModules(insertAt(mods(), i + 1, c))
    setOpen((s) => new Set(s).add(c.id))
  }
  /** Moves one module to before position `to`; it joins whatever step it lands inside, else becomes its own step. */
  const move = (from: number, to: number, key?: string) => {
    const list = mods()
    const rest = list.filter((_, j) => j !== from)
    const at = to > from ? to - 1 : to
    const moved = { ...list[from] } as Module
    const k = moved.type === 'day' ? undefined : (key ?? keyForDrop(rest, at))
    if (k) moved.step = k
    else delete moved.step
    setModules(insertAt(rest, at, moved))
  }
  /** Swaps a whole step with its neighbour. The DNA section at the top never moves. */
  const moveStep = (key: string, dir: -1 | 1) => {
    const groups = groupSteps(mods())
    const gi = groups.findIndex((g) => g.key === key)
    const j = gi + dir
    if (gi < 0 || j < 0 || j >= groups.length || isDnaHead(groups[j].modules[0])) return
    ;[groups[gi], groups[j]] = [groups[j], groups[gi]]
    setModules(groups.flatMap((g) => g.modules))
  }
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
    e.dataTransfer.setData('text/plain', d.kind === 'new' ? (d.calc ? (CALC_KINDS.find((c) => c.id === d.calc)?.label ?? 'Calculator') : moduleInfo(d.type).label) : 'module')
    if (image) e.dataTransfer.setDragImage(image, 24, 20)
  }
  const endDrag = () => {
    drag.current = null
    setDropAt(null)
    setDropKey(null)
  }
  const overCard = (e: DragEvent<HTMLElement>, i: number) => {
    if (!drag.current) return
    e.preventDefault()
    e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    setDropAt(e.clientY < r.top + r.height / 2 ? i : i + 1)
    setDropKey(null)
  }
  /** Dragging over a step's "add to this step" strip: the module joins that step. */
  const overStep = (e: DragEvent<HTMLElement>, end: number, key: string) => {
    if (!drag.current) return
    e.preventDefault()
    e.stopPropagation()
    setDropAt(end)
    setDropKey(key)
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
    const target = at ?? mods().length
    const key = dropKey ?? undefined
    if (d?.kind === 'new') add(d.type, target, key, d.calc)
    else if (d?.kind === 'move') move(d.index, target, key)
    endDrag()
  }

  // ---------------------------------------------------------- timeline edits

  /** Replaces the modules of the step with this key. */
  const editStep = (key: string, fn: (step: Module[]) => Module[]) => {
    const g = groupSteps(mods()).find((x) => x.key === key && x.modules[0].type !== 'day')
    if (!g) return
    const list = [...mods()]
    list.splice(g.start, g.modules.length, ...fn(g.modules))
    setModules(list)
  }
  /** Sets the last timer or incubation in a step so the step's total of that kind comes to `minutes`. */
  const setLength = (step: Module[], type: 'timer' | 'incubation', minutes: number) => {
    const idx = step.map((m, k) => (m.type === type ? k : -1)).filter((k) => k >= 0)
    if (!idx.length) return step
    const last = idx[idx.length - 1]
    const others = idx.slice(0, -1).reduce((sum, k) => sum + (Number((step[k] as { seconds?: number }).seconds) || 0), 0)
    return step.map((m, k) => (k === last ? ({ ...m, seconds: Math.max(60, minutes * 60 - others) } as Module) : m))
  }
  const timelineEdit: TimelineEdit = {
    onMove: (item: TimelineItem, shift: number) =>
      editStep(item.stepKey, (step) =>
        step.map((m, k) => {
          if (k !== 0) return m
          const copy = { ...m } as Module
          if (shift) copy.shiftMinutes = shift
          else delete copy.shiftMinutes
          return copy
        }),
      ),
    onResize: (item: TimelineItem, minutes: number) =>
      editStep(item.stepKey, (step) =>
        item.kind === 'step' ? setStepEstimate(step, 0, step.length, minutes) : setLength(step, item.kind === 'timer' ? 'timer' : 'incubation', minutes),
      ),
    onDayStart: (day: number, hhmm: string | null) => {
      if (day === 0) return setModules(setProtocolStart(mods(), hhmm))
      // Later days start at their day marker: the n-th day after the first.
      const markers = mods().map((m, i) => (m.type === 'day' ? i : -1)).filter((i) => i >= 0)
      const at = markers[mods()[0]?.type === 'day' ? day : day - 1]
      if (at === undefined) return
      setModules(mods().map((m, i) => (i === at && m.type === 'day' ? ({ ...m, ...(hhmm ? { start: hhmm } : {}) } as Module) : m)))
    },
    onOpen: (item: TimelineItem) => {
      const g = groupSteps(mods()).find((x) => x.key === item.stepKey && x.modules[0].type !== 'day')
      if (!g) return
      const target = g.modules.find((m) => (item.kind === 'timer' ? m.type === 'timer' : item.kind === 'wait' ? m.type === 'incubation' : true)) ?? g.modules[0]
      setOpen((s) => new Set(s).add(target.id))
      requestAnimationFrame(() => document.getElementById(`card-${target.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
    },
    onReset: () =>
      setModules(
        mods().map((m) => {
          if (m.shiftMinutes === undefined) return m
          const copy = { ...m } as Module
          delete copy.shiftMinutes
          return copy
        }),
      ),
  }

  // The element list sticks below the header while the protocol scrolls; it
  // is only ever as tall as the part of the window it is in, so its own
  // scrolling reaches the last element without scrolling the page first.
  const paletteRef = useRef<HTMLElement>(null)
  useFitToWindow(paletteRef)

  // The numbered fragments this protocol makes, for the # commands below.
  const products = useDnaProducts(draft.modules)

  const folderId = `folders-${draft.id}`
  // Every bit of text in the protocol, so #Tube and friends number through all of it.
  // …and the fragments the DNA tools make count as named too (V2.22.0), so
  // #Fragment in a step's text points at the same pieces and never hands out
  // a number a digest has already used.
  const hashTexts = () => [
    ...mods().flatMap((m) => (m.type === 'text' || m.type === 'callout' ? [m.body] : m.type === 'checklist' ? m.items : [m.title ?? ''])),
    ...products.map((p) => `{{Fragment ${p.number}}}`),
  ]
  return (
    <ProtocolModules.Provider value={draft.modules}>
    <div className="builder">
      <aside className="palette" aria-label="Modules" ref={paletteRef}>
        <div className="eyebrow">Elements · drag or click</div>
        {PALETTE_GROUPS.map((g) => (
          <PaletteGroup key={g.id} label={g.label} folded={g.folded}>
            {g.types.map((t) => {
              const info = moduleInfo(t)
              return (
                <button
                  key={t}
                  type="button"
                  className="pal-item"
                  draggable
                  onDragStart={(e) => startDrag(e, { kind: 'new', type: t })}
                  onDragEnd={endDrag}
                  onClick={() => add(t)}
                  aria-label={`Add ${info.label}`}
                >
                  <span className="kmark" style={{ background: info.colour }} aria-hidden="true" />
                  <span>
                    <strong>{info.label}</strong>
                    <small>{info.hint}</small>
                  </span>
                </button>
              )
            })}
          </PaletteGroup>
        ))}
        <PaletteGroup label="Calculators" folded>
          {CALC_KINDS.map((c) => (
            <button
              key={c.id}
              type="button"
              className="pal-item"
              draggable
              onDragStart={(e) => startDrag(e, { kind: 'new', type: 'calculator', calc: c.id })}
              onDragEnd={endDrag}
              onClick={() => add('calculator', undefined, undefined, c.id)}
              aria-label={`Add ${c.label} calculator`}
            >
              <span className="kmark" style={{ background: 'var(--k-calc)' }} aria-hidden="true" />
              <span>
                <strong>{c.label}</strong>
              </span>
            </button>
          ))}
        </PaletteGroup>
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
        {dnaSectionOf(draft.modules) && (
          <DnaUsedEditor
            m={dnaSectionOf(draft.modules)!}
            modules={draft.modules}
            onAdd={(entry) => setModules([...mods(), entry])}
            onChangeEntry={change}
            onRemoveEntry={remove}
          />
        )}
        <ProtocolTimeline modules={draft.modules} name={draft.name} edit={timelineEdit} />

        <HashScopeProvider value={hashTexts}>
        <div className="mlist" role="list" aria-label="Protocol steps" onDragOver={(e) => drag.current && e.preventDefault()} onDrop={(e) => drop(e, dropAt)}>
          {(() => {
            // The DNA section and its entries are shown above, not as steps.
            const groups = groupSteps(draft.modules).filter((g) => !isDnaHead(g.modules[0]))
            let stepNo = 0
            return groups.map((g, gi) => {
              const isDay = g.modules[0].type === 'day'
              if (!isDay) stepNo++
              const no = stepNo
              const multi = g.modules.length > 1
              const canJoin = !isDay && gi > 0 && groups[gi - 1].modules[0].type !== 'day'
              const end = g.start + g.modules.length
              return (
                <section key={g.key} role="listitem" className={`sgroup${isDay ? ' dayg' : ''}${dropKey === g.key ? ' drop-into' : ''}`} aria-label={isDay ? moduleSummary(g.modules[0]) : `Step ${no}`}>
                  {!isDay && (
                    <div className="sgroup-head">
                      <span className="num step-no">{no}</span>
                      <span className="eyebrow">{multi ? `Step ${no} · ${g.modules.length} modules shown together` : `Step ${no}`}</span>
                      <StepEstimate modules={g.modules} no={no} onChange={(minutes) => setModules(setStepEstimate(mods(), g.start, g.modules.length, minutes))} />
                      <span className="mcard-tools">
                        {canJoin && (
                          <button type="button" className="linkbtn" onClick={() => setModules(joinStepAbove(mods(), g.start))}>
                            Join step above
                          </button>
                        )}
                        {multi && (
                          <>
                            <button type="button" className="iconbtn" aria-label={`Move step ${no} up`} disabled={gi === 0} onClick={() => moveStep(g.key, -1)}>
                              ↑
                            </button>
                            <button type="button" className="iconbtn" aria-label={`Move step ${no} down`} disabled={gi === groups.length - 1} onClick={() => moveStep(g.key, 1)}>
                              ↓
                            </button>
                          </>
                        )}
                      </span>
                    </div>
                  )}
                  {g.modules.map((m, k) => {
                    const i = g.start + k
                    const info = moduleInfo(m.type)
                    const isOpen = open.has(m.id)
                    const up = () => (multi ? move(i, i - 1, g.key) : moveStep(g.key, -1))
                    const down = () => (multi ? move(i, i + 2, g.key) : moveStep(g.key, 1))
                    const upOff = multi ? k === 0 : gi === 0
                    const downOff = multi ? k === g.modules.length - 1 : gi === groups.length - 1
                    return (
                      <div
                        key={m.id}
                        id={`card-${m.id}`}
                        className={`mcard${m.type === 'day' ? ' day' : ''}${dropAt === i && !dropKey ? ' drop-before' : ''}${dropAt === i + 1 && i === draft.modules.length - 1 && !dropKey ? ' drop-after' : ''}`}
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
                          <TypeMark type={m.type} />
                          <button type="button" className="mcard-title" onClick={() => toggle(m.id)} aria-expanded={isOpen}>
                            <span className="eyebrow">{info.label}</span>
                            <span className="ellipsis">{moduleSummary(m)}</span>
                          </button>
                          <span className="mcard-tools">
                            {k > 0 && (
                              <button type="button" className="linkbtn" onClick={() => setModules(splitStepAt(mods(), i))}>
                                Own step
                              </button>
                            )}
                            <button type="button" className="iconbtn" aria-label={`Move ${info.label} up`} disabled={upOff} onClick={up}>
                              ↑
                            </button>
                            <button type="button" className="iconbtn" aria-label={`Move ${info.label} down`} disabled={downOff} onClick={down}>
                              ↓
                            </button>
                            <button type="button" className="iconbtn" aria-label={`Duplicate ${info.label}`} onClick={() => duplicate(i)}>
                              ⧉
                            </button>
                            <button type="button" className="iconbtn" aria-label={`Delete ${info.label}`} onClick={() => remove(m.id)}>
                              ×
                            </button>
                          </span>
                        </div>
                        {isOpen && (
                          <div className="mcard-body">
                            <ModuleEditor m={m} onChange={change} modules={draft.modules} onChangeOther={change} onAddModule={(mod) => setModules([...mods(), mod])} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {!isDay && <AddToStep no={no} onAdd={(t, c) => add(t, end, g.key, c)} onDragOver={(e) => overStep(e, end, g.key)} onDrop={(e) => {
                    e.stopPropagation()
                    drop(e, end)
                  }} />}
                </section>
              )
            })
          })()}
          <div
            className={`mdrop${dropAt === draft.modules.length && !dropKey ? ' on' : ''}${draft.modules.length === 0 ? ' big' : ''}`}
            onDragOver={(e) => {
              if (!drag.current) return
              e.preventDefault()
              e.stopPropagation()
              setDropAt(mods().length)
              setDropKey(null)
            }}
          >
            {draft.modules.length === 0 ? 'Drag modules here, or click one on the left' : 'Drop here for a new step'}
          </div>
        </div>
        </HashScopeProvider>
      </div>
    </div>
    </ProtocolModules.Provider>
  )
}

/** Keeps an element's max-height to the part of the window below its top, as the page scrolls. */
function useFitToWindow(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let frame = 0
    const fit = () => {
      frame = 0
      if (getComputedStyle(el).position !== 'sticky') return void el.style.removeProperty('max-height')
      const top = Math.max(0, el.getBoundingClientRect().top)
      el.style.maxHeight = `${Math.max(160, window.innerHeight - top)}px`
    }
    const later = () => {
      if (!frame) frame = requestAnimationFrame(fit)
    }
    fit()
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', later)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    ro?.observe(document.body)
    return () => {
      window.removeEventListener('scroll', later)
      window.removeEventListener('resize', later)
      ro?.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [ref])
}

/** A heading in the palette that opens and closes its list. */
function PaletteGroup({ label, folded = false, children }: { label: string; folded?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!folded)
  return (
    <div className={`pal-group${open ? ' open' : ''}`}>
      <button type="button" className="pal-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="pal-list">{children}</div>}
    </div>
  )
}

/**
 * The step's own estimate is kept on its first module, so it travels with the
 * step when it is moved. Joining two steps adds their estimates together.
 */
export function setStepEstimate(modules: Module[], start: number, count: number, minutes: number | null): Module[] {
  return modules.map((m, i) => {
    if (i < start || i >= start + count) return m
    const copy = { ...m } as Module
    delete copy.estimateMinutes
    if (i === start && minutes !== null) copy.estimateMinutes = minutes
    return copy
  })
}

/** "~ 20 min" on the step's heading: type 20, 1h 30, 1:30 or 2 d. Timers count if they add up to more. */
function StepEstimate({ modules, no, onChange }: { modules: Module[]; no: number; onChange: (minutes: number | null) => void }) {
  const manual = modules.reduce<number | null>((sum, m) => (m.estimateMinutes == null ? sum : (sum ?? 0) + m.estimateMinutes), null)
  const cost = stepCost(modules)
  const [text, setText] = useState<string | null>(null)
  const cancelled = useRef(false)
  const bad = text !== null && text.trim() !== '' && parseMinutes(text) === null
  const commit = () => {
    if (cancelled.current) return void ((cancelled.current = false), setText(null))
    if (text === null) return
    const v = parseMinutes(text)
    if (text.trim() === '' || v !== null) onChange(text.trim() === '' ? null : v)
    setText(null)
  }
  const placeholder = 'Time?'
  return (
    <span className="step-est" title="How long this step takes by hand. Type 20, 1h 30, 1:30 or 2 d. Timers and incubations come on top and are not hands-on time.">
      <span aria-hidden="true">⏱</span>
      <input
        className={`input sm num${bad ? ' bad' : ''}`}
        aria-label={`Time estimate for step ${no}`}
        value={text ?? (manual !== null ? formatMinutes(manual) : '')}
        placeholder={placeholder}
        onFocus={() => setText(manual !== null ? formatMinutes(manual) : '')}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') ((cancelled.current = true), (e.target as HTMLInputElement).blur())
        }}
      />
      {cost.timer > 0 && <span className="muted small">+ {formatMinutes(cost.timer)} timer</span>}
      {cost.wait > 0 && <span className="muted small">+ {formatMinutes(cost.wait)} incubation</span>}
    </span>
  )
}

/** "+ Add to step n": a small menu of module types, and a drop zone that joins the step. */
function AddToStep({ no, onAdd, onDragOver, onDrop }: { no: number; onAdd: (t: ModuleType, calc?: CalcKind) => void; onDragOver: (e: DragEvent<HTMLElement>) => void; onDrop: (e: DragEvent<HTMLElement>) => void }) {
  const [menu, setMenu] = useState(false)
  return (
    <div className="addstep" onDragOver={onDragOver} onDrop={onDrop}>
      <button type="button" className="linkbtn" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
        + Add to step {no}
      </button>
      {menu && (
        <div className="addstep-menu" role="menu" aria-label={`Add to step ${no}`}>
          {MODULE_INFO.filter((i) => i.type !== 'day' && i.type !== 'calculator').map((info) => (
            <button
              key={info.type}
              type="button"
              role="menuitem"
              onClick={() => {
                onAdd(info.type)
                setMenu(false)
              }}
            >
              <span className="kmark" style={{ background: info.colour }} aria-hidden="true" />
              {info.label}
            </button>
          ))}
          <select
            className="input sm"
            aria-label="Add a calculator"
            value=""
            onChange={(e) => {
              if (!e.target.value) return
              onAdd('calculator', e.target.value as CalcKind)
              setMenu(false)
            }}
          >
            <option value="">Calculator…</option>
            {CALC_KINDS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}
