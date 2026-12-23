import { LabShare, useLabMark } from '../lab/LabShare'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { COMPUTER } from '../lib/platform'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { Chip, useProjects } from '../projects/ProjectsPages'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { useOpenTab } from '../shell/tabs'
import { MAX_BINARY_BYTES, PLASMID_EXT } from '../storage/folder/folderStore'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { bpLabel, cutsFor, fragments, reverseComplement, singleCutters, type Cut, type Enzyme } from '../domain/enzymes'
import { enzymeNotation } from '../domain/enzymeStore'
import { PlasmidPreps } from '../samples/PlasmidPreps'
import { AddEnzyme as AddEnzymePanel } from '../settings/EnzymeSettings'
import { parseSequenceFile, readSequenceFile, type ParsedSequence } from '../domain/genbank'
import {
  bindings,
  cleanSequence,
  FEATURE_KINDS,
  FEATURE_PALETTE,
  featureBp,
  gcPercent,
  isSiteKind,
  kindLabel,
  newFeature,
  newPlasmid,
  newPrimer,
  placed,
  plasmidLength,
  plasmidRow,
  primerRow,
  primerTm,
  purposeLabel,
  sortedFeatures,
  toPlasmid,
  toPrimer,
  type Feature,
  type FeatureKind,
  type Plasmid,
  type Primer,
} from '../domain/plasmids'
import { PlasmidMap } from './PlasmidMap'
import { ordered, selectionLength, SequenceView, type PrimerBar, type Selection } from './SequenceView'
import { NavIcon } from '../shell/NavIcons'
import { useChosenEnzymes, useEnzymes } from './useEnzymes'

// The plasmid repository and the plasmid editor.
//
// The repository is a list of constructs; a file dropped on it (SnapGene
// .dna, GenBank, ApE or FASTA) becomes an entry with its sequence, its
// features and, from a .dna file, its primers. The editor is the page for one
// plasmid: a map, the bases themselves, the enzymes, the features and every
// primer in the repository that binds, each on its own tab.
//
// Files are kept in the Mac folder under plasmids/files, the same way
// attachments are: the record says what exists, the file never leaves the
// folder.

const ACCEPT = PLASMID_EXT.map((e) => `.${e}`).join(',')
const SHOW_FRAGMENTS = 8

export function usePlasmidRecords(includeArchived = false, library = false): Plasmid[] {
  const records = useRecords('plasmids', { lab: true, shared: !library })
  return useMemo(
    () =>
      records
        .map((r) => toPlasmid(r.data))
        .filter((p) => !p.deleted_at && (includeArchived || !p.archived_at))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [records, includeArchived],
  )
}

export function usePrimerRecords(includeArchived = false, library = false): Primer[] {
  const records = useRecords('primers', { lab: true, shared: !library })
  return useMemo(
    () =>
      records
        .map((r) => toPrimer(r.data))
        .filter((p) => !p.deleted_at && (includeArchived || !p.archived_at))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [records, includeArchived],
  )
}

/** What a protocol may point at: yours, the lab's and what comes with something shared with you. `library` leaves that last part out. */
export const usePlasmids = (): Plasmid[] => usePlasmidRecords(false)
export const usePrimers = (): Primer[] => usePrimerRecords(false)

export const tmLabel = (tm: number | null) => (tm === null ? '—' : `${tm.toFixed(1)} °C`)

export const fileStem = (name: string, fallback = 'plasmid') =>
  name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || fallback

/** A name for an entry made from a file: what the file says, else the file name. */
const entryName = (parsed: ParsedSequence | null, file: File) => parsed?.name?.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Imported plasmid'

export const fieldId = (label: string) => `pf-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

/**
 * A field that keeps what is being typed and reports it when the field is
 * left. Writing straight through on every keystroke loses letters: the save
 * is asynchronous, and the record coming back resets the box to what it held
 * a moment ago. This is also how the rest of the app behaves — type, then
 * move on.
 */
function useDraft<T extends string | number | null>(value: T): [string, (v: string) => void, () => string, boolean] {
  const text = value === null || value === undefined ? '' : String(value)
  const [draft, setDraft] = useState(text)
  const seen = useRef(text)
  const dirty = useRef(false)
  // The value changed somewhere else (another panel, a sync): take it, unless
  // this box is being typed in.
  useEffect(() => {
    if (text !== seen.current) {
      seen.current = text
      if (!dirty.current) setDraft(text)
    }
  }, [text])
  const set = (v: string) => {
    dirty.current = true
    setDraft(v)
  }
  const settle = () => {
    dirty.current = false
    seen.current = draft
    return draft
  }
  return [draft, set, settle, text !== draft]
}

export function Text({
  label,
  value,
  onChange,
  type = 'text',
  hint,
  disabled,
}: {
  label: string
  value: string | null
  onChange: (v: string | null) => void
  type?: string
  hint?: string
  disabled?: boolean
}) {
  const id = fieldId(label)
  const [draft, set, settle, changed] = useDraft(value)
  const commit = () => {
    const next = settle().trim()
    if (changed) onChange(next || null)
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type={type}
        value={draft}
        disabled={disabled}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

/** The same thing for a number, which may also be left empty. */
export function Num({
  label,
  value,
  onChange,
  hint,
  disabled,
  min = 0,
  step,
  placeholder,
}: {
  label: string
  value: number | null
  onChange: (v: number | null) => void
  hint?: string
  disabled?: boolean
  min?: number
  step?: string
  placeholder?: string
}) {
  const id = fieldId(label)
  const [draft, set, settle, changed] = useDraft(value)
  const commit = () => {
    const next = settle().trim()
    if (!changed) return
    if (next === '') return onChange(null)
    const n = Number(next)
    if (Number.isFinite(n)) onChange(n)
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type="number"
        min={min}
        step={step}
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ the list

export function PlasmidsPage() {
  const { storage, folder } = useStorage()
  const { canWrite, reason } = useCanWrite('plasmids')
  const plasmids = usePlasmidRecords(false, true)
  const mark = useLabMark('plasmids')
  const primers = usePrimerRecords(false, true)
  const projects = useProjects().live
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [find, setFind] = useState('')
  const [said, setSaid] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const q = find.trim().toLowerCase()
  const shown = plasmids.filter((p) => !q || `${p.name} ${p.selection ?? ''} ${p.source ?? ''} ${p.notes ?? ''}`.toLowerCase().includes(q))

  const create = () =>
    run(async () => {
      const p = newPlasmid('New plasmid')
      await storage.save('plasmids', plasmidRow(p))
      navigate(`/plasmids/${p.id}`)
    })

  /**
   * Each file becomes a plasmid. The file itself is kept in the folder when
   * one is connected; what was read out of it is saved either way, and a .dna
   * file's primers join the primer repository unless they are already in it.
   */
  const importFiles = (files: File[]) =>
    run(async () => {
      const notes: string[] = []
      let last: string | null = null
      for (const file of files) {
        if (file.size > MAX_BINARY_BYTES) throw new Error(`${file.name} is ${Math.round(file.size / 1024 / 1024)} MB, over the ${MAX_BINARY_BYTES / 1024 / 1024} MB limit.`)
        const parsed = await readSequenceFile(file)
        const p = newPlasmid(entryName(parsed, file))
        if (parsed) {
          p.sequence = parsed.sequence || null
          p.length = parsed.length ?? (parsed.sequence ? parsed.sequence.length : null)
          p.circular = parsed.circular
          p.features = parsed.features
        }
        if (folder.state === 'ready') {
          const ext = (file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
          const fileName = `${fileStem(file.name)}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6)}${ext ? `.${ext}` : ''}`
          await storage.folder.writeBinary(`plasmids/files/${fileName}`, file)
          p.file_name = fileName
          p.original_name = file.name
          p.mime = file.type || ''
          p.bytes = file.size
        }
        await storage.save('plasmids', plasmidRow(p))
        last = p.id
        let added = 0
        for (const found of parsed?.primers ?? []) {
          if (primers.some((x) => x.sequence === found.sequence)) continue
          const primer: Primer = {
            ...newPrimer(found.name),
            sequence: found.sequence,
            notes: found.note,
            plasmid_ids: [p.id],
          }
          await storage.save('primers', primerRow(primer))
          added++
        }
        notes.push(
          `${p.name}: ${parsed?.sequence ? `${parsed.sequence.length} bases` : 'no sequence read'}${parsed?.features.length ? `, ${parsed.features.length} features` : ''}${
            added ? `, ${added} primer${added === 1 ? '' : 's'}` : ''
          }`,
        )
      }
      if (input.current) input.current.value = ''
      setSaid(notes.join(' · '))
      if (files.length === 1 && last) navigate(`/plasmids/${last}`)
    })

  return (
    <>
      <PageHead
        crumb="Repository"
        title="Plasmids"
        actions={
          canWrite && (
            <>
              <label className="btn" style={{ cursor: 'pointer' }}>
                Import files
                <input
                  ref={input}
                  type="file"
                  accept={ACCEPT}
                  multiple
                  aria-label="Import plasmid files"
                  style={{ display: 'none' }}
                  disabled={busy}
                  onChange={(e) => void importFiles(Array.from(e.target.files ?? []))}
                />
              </label>
              <button className="btn primary" disabled={busy} onClick={create}>
                New plasmid
              </button>
            </>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {said && (
          <p className="notice" role="status">
            {said}
          </p>
        )}
        {!canWrite && <p className="hint">{reason ?? `The repository is written up on the ${COMPUTER}.`}</p>}
        <p className="hint">
          SnapGene <code>.dna</code>, GenBank, ApE and FASTA files are read on import: the sequence, the shape, the features and, from a SnapGene file, its primers.{' '}
          <Link to="/primers" className="linkbtn">
            Primers
          </Link>{' '}
          are a repository of their own.
        </p>
        <div className="field">
          <label htmlFor="pl-find">Search</label>
          <input id="pl-find" className="input" value={find} placeholder="Name, marker, source" onChange={(e) => setFind(e.target.value)} />
        </div>

        {shown.length === 0 ? (
          <Empty title={plasmids.length ? 'Nothing matches' : 'No plasmids yet'}>
            {plasmids.length ? 'Try a shorter search.' : 'Import a SnapGene or GenBank file, or start an empty entry, and it appears here with its length, its marker and its map.'}
          </Empty>
        ) : (
          <div className="plasmid-grid">
            {shown.map((p) => {
              const length = plasmidLength(p)
              return (
                <Link key={p.id} to={`/plasmids/${p.id}`} className="plasmid-card">
                  <div className="row-between">
                    <strong>{p.name}</strong>
                    {mark(p.id)}
                    <span className="num muted">{length ? bpLabel(length) : 'no length'}</span>
                  </div>
                  <small>
                    {p.circular ? 'circular' : 'linear'}
                    {p.selection ? ` · ${p.selection}` : ''}
                    {p.features.length ? ` · ${p.features.length} feature${p.features.length === 1 ? '' : 's'}` : ''}
                    {p.sequence ? ' · sequence' : ''}
                  </small>
                  <div className="culture-tags">
                    {p.project_ids.map((id) => {
                      const project = projects.find((x) => x.id === id)
                      return project ? <Chip key={id} colour={project.colour} label={project.name} /> : null
                    })}
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ the editor

type EditorTab = 'map' | 'sequence' | 'enzymes' | 'features' | 'primers'

interface Shown {
  features: boolean
  cuts: boolean
  primers: boolean
  complement: boolean
}

export function PlasmidPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('plasmids')
  const plasmids = usePlasmids()
  const primers = usePrimers()
  const enzymes = useEnzymes()
  const [chosen, setChosen] = useChosenEnzymes()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const openTab = useOpenTab()
  const [tab, setTab] = useState<EditorTab>('map')
  const [panel, setPanel] = useState<'details' | 'feature' | 'sequence' | 'enzymes' | 'newEnzyme' | 'primers' | null>(null)
  const [draft, setDraft] = useState<Feature | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [show, setShow] = useState<Shown>({
    features: true,
    cuts: true,
    primers: true,
    complement: true,
  })
  const [pickedPrimers, setPickedPrimers] = useState<string[] | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  // Two edits in a row (a name typed, then a marker chosen) would otherwise
  // both be built from the record as it was when the panel opened, and the
  // second would quietly undo the first. Each save is merged onto the last
  // one this page made.
  const mine = useRef<Plasmid | null>(null)
  useEffect(() => {
    mine.current = null
  }, [id])

  const plasmid = plasmids.find((p) => p.id === id)
  const length = plasmid ? plasmidLength(plasmid) : 0
  const features = useMemo(() => (plasmid ? sortedFeatures(plasmid) : []), [plasmid])
  const cuts: Cut[] = useMemo(
    () => (plasmid?.sequence && show.cuts ? cutsFor(plasmid.sequence, chosen, plasmid.circular, enzymes) : []),
    [plasmid?.sequence, plasmid?.circular, chosen, enzymes, show.cuts],
  )
  const pieces = useMemo(() => (plasmid?.sequence ? fragments(plasmid.sequence, cuts, plasmid.circular) : []), [plasmid?.sequence, plasmid?.circular, cuts])
  const bySize = useMemo(() => [...pieces].sort((a, b) => b.bp - a.bp), [pieces])
  const singles = useMemo(() => (plasmid?.sequence ? singleCutters(plasmid.sequence, plasmid.circular, enzymes) : []), [plasmid?.sequence, plasmid?.circular, enzymes])

  // Every primer in the repository is searched against the sequence; picking
  // primers by hand replaces that with exactly the ones picked.
  const binders = useMemo(() => {
    if (!plasmid) return []
    const list = pickedPrimers ? primers.filter((p) => pickedPrimers.includes(p.id)) : primers
    return list
      .map((primer) => ({ primer, where: bindings(primer.sequence, plasmid) }))
      .filter((b) => b.where.length > 0 || !!pickedPrimers || b.primer.plasmid_ids.includes(plasmid.id))
      .sort((a, b) => (a.where[0]?.at ?? 0) - (b.where[0]?.at ?? 0) || a.primer.name.localeCompare(b.primer.name))
  }, [plasmid, primers, pickedPrimers])

  const primerBars: PrimerBar[] = useMemo(
    () =>
      binders.flatMap(({ primer, where }) =>
        where.map((w) => ({
          id: primer.id,
          name: primer.name,
          at: w.at,
          length: primer.sequence.length,
          strand: w.strand,
        })),
      ),
    [binders],
  )

  if (!plasmid)
    return (
      <>
        <PageHead crumb="Repository" title="Not found" />
        <div className="page">
          <Empty title="No such plasmid">
            <Link to="/plasmids" className="linkbtn">
              All plasmids
            </Link>
          </Empty>
        </div>
      </>
    )

  const save = (patch: Partial<Plasmid>) => {
    const next = { ...(mine.current ?? plasmid), ...patch }
    mine.current = next
    return run(() => storage.save('plasmids', plasmidRow(next)))
  }
  const saveFeature = (f: Feature) => {
    const now = (mine.current ?? plasmid).features
    return save({
      features: now.some((x) => x.id === f.id) ? now.map((x) => (x.id === f.id ? f : x)) : [...now, f],
    })
  }
  const dropFeature = (f: Feature) =>
    save({
      features: (mine.current ?? plasmid).features.filter((x) => x.id !== f.id),
    })
  const editFeature = (f: Feature) => {
    setSelected(f.id)
    if (!canWrite) return
    setDraft(plasmid.features.find((x) => x.id === f.id) ?? f)
    setPanel('feature')
  }
  const addFeature = (from: number, to: number) => {
    setDraft(newFeature('misc', from, to))
    setPanel('feature')
  }
  /**
   * A primer from here: the selected bases when there is a selection, an
   * empty entry otherwise. Either way it opens in a tab of its own, which is
   * where a primer is written up.
   */
  const newPrimerHere = () =>
    run(async () => {
      const picked = sel && plasmid.sequence ? plasmid.sequence.slice(sel.from - 1, sel.to) : ''
      const p: Primer = {
        ...newPrimer(picked ? `${plasmid.name} ${sel!.from}F` : `${plasmid.name} primer`),
        sequence: picked,
        plasmid_ids: [plasmid.id],
      }
      await storage.save('primers', primerRow(p))
      openTab(`/primers/${p.id}`, p.name)
    })
  /** Take an enzyme off the map without hunting for it in the long list. */
  const dropEnzyme = (name: string) => setChosen(chosen.filter((n) => n.toLowerCase() !== name.toLowerCase()))
  /**
   * Take a primer off the map. The repository is searched by default, so
   * hiding one means switching to a chosen list: everything that binds now,
   * less this one.
   */
  const dropPrimer = (id: string) => setPickedPrimers((pickedPrimers ?? binders.map((b) => b.primer.id)).filter((x) => x !== id))
  const archive = () =>
    run(async () => {
      await storage.save(
        'plasmids',
        plasmidRow({
          ...(mine.current ?? plasmid),
          archived_at: new Date().toISOString(),
        }),
      )
      navigate('/plasmids')
    })

  const sel = selection ? ordered(selection) : null
  const selText = sel && plasmid.sequence ? plasmid.sequence.slice(sel.from - 1, sel.to) : ''

  const toggle = (k: keyof Shown) => setShow({ ...show, [k]: !show[k] })

  return (
    <>
      <PageHead
        crumb={`Plasmid${plasmid.selection ? ` · ${plasmid.selection}` : ''}`}
        title={plasmid.name}
        actions={
          canWrite && (
            <>
              <button className="btn" onClick={() => setPanel('sequence')}>
                Paste sequence
              </button>
              <button className="btn" onClick={() => setPanel('details')}>
                Details
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (confirm(`Archive “${plasmid.name}”? It leaves the repository and waits in Settings → Archive until you restore it or delete it for good.`))
                    void archive()
                }}
              >
                Archive
              </button>
            </>
          )
        }
      />
      <div className="page wide">
        <LabShare kind="plasmids" id={plasmid.id} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {said && (
          <p className="notice" role="status">
            {said}
          </p>
        )}

        <Tabs
          tabs={[
            { id: 'map' as const, label: 'Map' },
            {
              id: 'sequence' as const,
              label: 'Sequence',
              count: plasmid.sequence?.length,
            },
            { id: 'enzymes' as const, label: 'Enzymes', count: cuts.length },
            {
              id: 'features' as const,
              label: 'Features',
              count: features.length,
            },
            { id: 'primers' as const, label: 'Primers', count: binders.length },
          ]}
          value={tab}
          onChange={setTab}
        />

        {/* The drawing controls. Only on the tabs that draw something, and
            marked with their own symbols so they are not read as a second
            row of tabs. */}
        {(tab === 'map' || tab === 'sequence') && (
          <div className="editor-bar">
            <div className="choices" role="group" aria-label="Shape">
              {[true, false].map((circular) => (
                <button key={String(circular)} type="button" aria-pressed={plasmid.circular === circular} disabled={!canWrite || busy} onClick={() => void save({ circular })}>
                  {circular ? 'Circular' : 'Linear'}
                </button>
              ))}
            </div>
            <div className="toggles" role="group" aria-label="What to show">
              {([
                { k: 'features' as const, icon: 'features' as const, label: 'Features' },
                { k: 'cuts' as const, icon: 'cuts' as const, label: 'Enzymes' },
                { k: 'primers' as const, icon: 'primers' as const, label: 'Primers' },
                ...(tab === 'sequence' || tab === 'map' ? [{ k: 'complement' as const, icon: 'strands' as const, label: 'Other strand' }] : []),
              ]).map((t) => (
                <button key={t.k} type="button" className="toggle" aria-pressed={show[t.k]} aria-label={`Show ${t.label.toLowerCase()}`} title={t.label} onClick={() => toggle(t.k)}>
                  <NavIcon name={t.icon} />
                </button>
              ))}
            </div>
            {canWrite && (
              <div className="actions tight">
                <button className="btn" onClick={() => setPanel('enzymes')}>
                  Enzymes…
                </button>
                <button className="btn" onClick={() => setPanel('newEnzyme')}>
                  Add an enzyme
                </button>
                <button className="btn" onClick={() => setPanel('primers')}>
                  Primers…
                </button>
                <button className="btn" onClick={() => void newPrimerHere()}>
                  New primer
                </button>
              </div>
            )}
            <span className="grow" />
            <span className="hint">
              {length ? bpLabel(length) : 'no length'}
              {plasmid.sequence ? ` · ${gcPercent(plasmid.sequence).toFixed(1)} % GC` : ''}
            </span>
          </div>
        )}

        {/* The bar is always here on these tabs, even with nothing selected:
            appearing only on a selection would push the bases down mid-drag,
            and the drag would be left behind. */}
        {(tab === 'sequence' || tab === 'features' || tab === 'primers') && (
          <div className="editor-bar selection" role="status">
            {!sel ? (
              <span className="hint">Nothing selected. Drag across the bases on the Sequence tab to select a range.</span>
            ) : (
              <>
                <strong className="num">
                  {sel.from}–{sel.to}
                </strong>
                <span className="hint">
                  {selectionLength(sel)} bp · {gcPercent(selText).toFixed(0)} % GC
                </span>
                {canWrite && (
                  <button className="btn" onClick={() => addFeature(sel.from, sel.to)}>
                    Add a feature here
                  </button>
                )}
                <button className="btn" onClick={() => void navigator.clipboard?.writeText(selText).then(() => setSaid(`${selectionLength(sel)} bases copied.`))}>
                  Copy
                </button>
                <button
                  className="btn"
                  onClick={() => void navigator.clipboard?.writeText(reverseComplement(selText)).then(() => setSaid(`${selectionLength(sel)} bases copied, reverse complement.`))}
                >
                  Copy reverse complement
                </button>
                <button className="btn" onClick={() => setSelection(null)}>
                  Clear
                </button>
              </>
            )}
          </div>
        )}

        {tab === 'map' && (
          <>
            <PlasmidMap
              plasmid={plasmid}
              features={show.features ? features : []}
              cuts={cuts}
              primers={show.primers ? primerBars : []}
              selected={selected}
              onSelect={(fid) => editFeature(features.find((f) => f.id === fid) ?? features[0])}
              complement={show.complement}
            />
            <div className="plasmid-under">
              <dl className="kv">
                <dt>Length</dt>
                <dd className="num">{length ? `${length} bp` : 'not set'}</dd>
                <dt>Shape</dt>
                <dd>{plasmid.circular ? 'Circular' : 'Linear'}</dd>
                <dt>Sequence</dt>
                <dd>{plasmid.sequence ? `${plasmid.sequence.length} bp · ${gcPercent(plasmid.sequence).toFixed(1)} % GC` : 'none'}</dd>
                <dt>Marker</dt>
                <dd>{plasmid.selection ?? '—'}</dd>
                <dt>Source</dt>
                <dd>{plasmid.source ?? '—'}</dd>
                <dt>Features</dt>
                <dd className="num">{features.length}</dd>
                <dt>Primers binding</dt>
                <dd className="num">{binders.length}</dd>
              </dl>
            </div>
            <MapFile
              plasmid={plasmid}
              canWrite={canWrite}
              busy={busy}
              onSaved={(patch, message) =>
                void run(async () => {
                  await storage.save('plasmids', plasmidRow({ ...(mine.current ?? plasmid), ...patch }))
                  mine.current = { ...(mine.current ?? plasmid), ...patch }
                  setSaid(message)
                })
              }
            />
            {plasmid.notes && (
              <section className="section" aria-labelledby="p-notes">
                <h2 className="h2" id="p-notes">
                  Notes
                </h2>
                <p className="prewrap">{plasmid.notes}</p>
              </section>
            )}
          </>
        )}

        {tab === 'sequence' && (
          <section className="section" aria-labelledby="p-seq">
            <h2 className="h2" id="p-seq">
              Sequence
            </h2>
            <SequenceView
              plasmid={plasmid}
              features={features}
              cuts={cuts}
              primers={primerBars}
              show={show}
              selection={selection}
              onSelect={setSelection}
              onPickFeature={editFeature}
              onPickPrimer={(pid) => openTab(`/primers/${pid}`, primers.find((p) => p.id === pid)?.name ?? 'Primer')}
            />
          </section>
        )}

        {tab === 'enzymes' && (
          <section className="section" aria-labelledby="p-cuts">
            <div className="row-between">
              <h2 className="h2" id="p-cuts">
                Restriction sites
              </h2>
              <button className="btn" onClick={() => setPanel('enzymes')}>
                Choose enzymes
              </button>
            </div>
            {!plasmid.sequence ? (
              <p className="hint">Cut positions come from the sequence. Paste one in, or import a SnapGene or GenBank file, and they are worked out here.</p>
            ) : (
              <>
                <p className="hint">
                  {chosen.length} enzyme{chosen.length === 1 ? '' : 's'} chosen out of {enzymes.length} in the repository · {cuts.length} cut
                  {cuts.length === 1 ? '' : 's'}.{' '}
                  <Link to="/settings/enzymes" className="linkbtn">
                    Add your own
                  </Link>
                </p>
                <EnzymeTable chosen={chosen} enzymes={enzymes} cuts={cuts} onDrop={dropEnzyme} />
                {pieces.length > 1 && (
                  <>
                    <p className="calc-summary">
                      Fragments:{' '}
                      {bySize
                        .slice(0, SHOW_FRAGMENTS)
                        .map((f) => bpLabel(f.bp))
                        .join(' + ')}
                    </p>
                    {bySize.length > SHOW_FRAGMENTS && (
                      <p className="hint">
                        Largest {SHOW_FRAGMENTS} of {bySize.length}, as they would run on a gel. The smallest is {bpLabel(bySize[bySize.length - 1].bp)}.
                      </p>
                    )}
                  </>
                )}
                {singles.length > 0 && (
                  <p className="hint">
                    Cuts once:{' '}
                    {singles
                      .slice(0, 24)
                      .map((s) => `${s.enzyme} (${s.at})`)
                      .join(', ')}
                    {singles.length > 24 ? ` and ${singles.length - 24} more` : ''}.
                  </p>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'features' && (
          <section className="section" aria-labelledby="p-features">
            <div className="row-between">
              <h2 className="h2" id="p-features">
                Features
              </h2>
              {canWrite && (
                <button className="btn" onClick={() => addFeature(sel?.from ?? 1, sel?.to ?? Math.min(length || 100, 100))}>
                  Add a feature
                </button>
              )}
            </div>
            {features.length === 0 ? (
              <p className="hint">
                A feature is a name, a range and a colour. Select a range on the Sequence tab and add it here; modification sites (phosphorylation, glycosylation and the rest) go
                in by base or by residue in a coding sequence.
              </p>
            ) : (
              <table className="tbl features">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Kind</th>
                    <th>From</th>
                    <th>To</th>
                    <th>Strand</th>
                    <th>Length</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {features.map((f) => {
                    const original = plasmid.features.find((x) => x.id === f.id) ?? f
                    return (
                      <tr key={f.id} className={`clickable${selected === f.id ? ' on' : ''}`} onClick={() => editFeature(f)}>
                        <td>
                          <span className="feature-dot" style={{ background: f.colour }} aria-hidden="true" /> {f.name}
                        </td>
                        <td>{kindLabel(f.kind)}</td>
                        <td className="num">{isSiteKind(f.kind) && original.aa ? `residue ${original.aa}` : f.start}</td>
                        <td className="num">{f.end}</td>
                        <td>{f.strand === -1 ? 'Reverse' : 'Forward'}</td>
                        <td className="num">{length ? bpLabel(featureBp(f, length)) : '—'}</td>
                        <td>{f.note ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </section>
        )}

        {tab === 'primers' && (
          <section className="section" aria-labelledby="p-primers">
            <div className="row-between">
              <h2 className="h2" id="p-primers">
                Primers
              </h2>
              <div className="actions">
                {canWrite && sel && selText.length >= 8 && (
                  <>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const p: Primer = {
                            ...newPrimer(`${plasmid.name} ${sel.from}F`),
                            sequence: selText,
                            direction: 'fwd',
                            plasmid_ids: [plasmid.id],
                          }
                          await storage.save('primers', primerRow(p))
                          setSaid(`${p.name} added to the primer repository.`)
                        })
                      }
                    >
                      New forward primer from the selection
                    </button>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const p: Primer = {
                            ...newPrimer(`${plasmid.name} ${sel.to}R`),
                            sequence: reverseComplement(selText),
                            direction: 'rev',
                            plasmid_ids: [plasmid.id],
                          }
                          await storage.save('primers', primerRow(p))
                          setSaid(`${p.name} added to the primer repository.`)
                        })
                      }
                    >
                      New reverse primer
                    </button>
                  </>
                )}
                <button className="btn" onClick={() => setPanel('primers')}>
                  {pickedPrimers ? 'Primers chosen by hand' : 'Choose primers'}
                </button>
              </div>
            </div>
            <p className="hint">
              {pickedPrimers
                ? `${pickedPrimers.length} primer${pickedPrimers.length === 1 ? '' : 's'} chosen by hand.`
                : `Every primer in the repository is searched against this sequence; the ${binders.length} that bind are listed.`}
            </p>
            {binders.length === 0 ? (
              <p className="hint">Nothing binds. A primer added to the repository shows up here as soon as its sequence is found in this plasmid, on either strand.</p>
            ) : (
              <table className="tbl primers">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Purpose</th>
                    <th>Tm</th>
                    <th>Binds at</th>
                    <th>Sequence</th>
                    <th />
                    <th className="tight" />
                  </tr>
                </thead>
                <tbody>
                  {binders.map(({ primer, where }) => (
                    <tr key={primer.id}>
                      <td>{primer.name}</td>
                      <td>{purposeLabel(primer.purpose)}</td>
                      <td className="num">{tmLabel(primerTm(primer))}</td>
                      <td className="num">{where.length ? where.map((w) => `${w.at}${w.strand === -1 ? ' ←' : ''}`).join(', ') : 'not found here'}</td>
                      <td className="mono">{primer.sequence}</td>
                      <td>
                        <button className="btn" onClick={() => openTab(`/primers/${primer.id}`, primer.name)}>
                          Open
                        </button>
                      </td>
                      <td className="tight">
                        <button className="iconbtn" aria-label={`Take ${primer.name} off the map`} title="Take it off the map" onClick={() => dropPrimer(primer.id)}>
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
        <PlasmidPreps plasmidId={plasmid.id} />
      </div>

      {panel === 'details' && (
        <SidePanel title={plasmid.name} onClose={() => setPanel(null)}>
          <PlasmidFields plasmid={plasmid} busy={busy} onChange={(patch) => void save(patch)} />
        </SidePanel>
      )}
      {panel === 'sequence' && (
        <SidePanel title="Sequence" onClose={() => setPanel(null)}>
          <SequenceFields plasmid={plasmid} onSave={(patch) => void save(patch).then(() => setPanel(null))} busy={busy} />
        </SidePanel>
      )}
      {panel === 'enzymes' && (
        <SidePanel title="Enzymes" onClose={() => setPanel(null)}>
          <EnzymePicker chosen={chosen} enzymes={enzymes} onChange={setChosen} />
        </SidePanel>
      )}
      {panel === 'newEnzyme' && (
        <SidePanel title="Add an enzyme" onClose={() => setPanel(null)}>
          <AddEnzymePanel
            onAdded={(e) => {
              setChosen([...chosen.filter((n) => n.toLowerCase() !== e.name.toLowerCase()), e.name])
              setSaid(`${e.name} added to the repository and switched on here.`)
              setPanel(null)
            }}
          />
        </SidePanel>
      )}
      {panel === 'primers' && (
        <SidePanel title="Primers" onClose={() => setPanel(null)}>
          <PrimerPicker primers={primers} picked={pickedPrimers} plasmid={plasmid} onChange={setPickedPrimers} />
        </SidePanel>
      )}
      {panel === 'feature' && draft && (
        <SidePanel
          title={draft.name || 'Feature'}
          onClose={() => {
            setPanel(null)
            setDraft(null)
          }}
        >
          <FeatureFields draft={draft} features={plasmid.features} length={length} onChange={setDraft} />
          <div className="actions">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void saveFeature(draft).then(() => {
                  setPanel(null)
                  setDraft(null)
                })
              }
            >
              Save
            </button>
            {plasmid.features.some((x) => x.id === draft.id) && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (!confirm(`Remove “${draft.name}” from the map?`)) return
                  void dropFeature(draft).then(() => {
                    setPanel(null)
                    setDraft(null)
                  })
                }}
              >
                Remove
              </button>
            )}
          </div>
        </SidePanel>
      )}
    </>
  )
}

// ------------------------------------------------------------------ the enzyme table

function EnzymeTable({ chosen, enzymes, cuts, onDrop }: { chosen: string[]; enzymes: Enzyme[]; cuts: Cut[]; onDrop: (name: string) => void }) {
  const rows = chosen
    .map((name) => enzymes.find((e) => e.name.toLowerCase() === name.toLowerCase()))
    .filter((e): e is Enzyme => !!e)
    .map((e) => ({
      e,
      at: cuts.filter((c) => c.enzyme === e.name).map((c) => c.at),
    }))
    .sort((a, b) => b.at.length - a.at.length || a.e.name.localeCompare(b.e.name))
  if (!rows.length) return <p className="hint">No enzymes chosen yet.</p>
  return (
    <table className="tbl enzymes">
      <thead>
        <tr>
          <th>Enzyme</th>
          <th>Site</th>
          <th>Cuts</th>
          <th>At</th>
          <th>Ends</th>
          <th className="tight" />
        </tr>
      </thead>
      <tbody>
        {rows.map(({ e, at }) => (
          <tr key={e.name} className={at.length === 1 ? 'on' : undefined}>
            <td className="keepcase">{e.name}</td>
            <td className="mono">{enzymeNotation(e)}</td>
            <td className="num">{at.length}</td>
            <td className="num">{at.length ? at.slice(0, 12).join(', ') + (at.length > 12 ? `, and ${at.length - 12} more` : '') : '—'}</td>
            <td>{e.group === 'blunt' ? 'blunt' : `${e.group} overhang`}</td>
            <td className="tight">
              <button className="iconbtn" aria-label={`Take ${e.name} off the map`} title="Take it off the map" onClick={() => onDrop(e.name)}>
                ×
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ------------------------------------------------------------------ the map file

function MapFile({ plasmid, canWrite, busy, onSaved }: { plasmid: Plasmid; canWrite: boolean; busy: boolean; onSaved: (patch: Partial<Plasmid>, message: string) => void }) {
  const { storage, folder } = useStorage()
  const { error, run } = useAction()
  const input = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const path = plasmid.file_name ? `plasmids/files/${plasmid.file_name}` : null

  useEffect(() => {
    if (!path || folder.state !== 'ready' || !plasmid.mime?.startsWith('image/')) return
    let live = true
    let made: string | null = null
    void storage.folder
      .readBinary(path)
      .then((blob) => {
        if (!live || !blob) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      })
      .catch(() => undefined)
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
      setUrl(null)
    }
  }, [path, folder.state, plasmid.mime, storage])

  const add = (file: File | null | undefined) => {
    if (!file) return
    void run(async () => {
      if (file.size > MAX_BINARY_BYTES) throw new Error(`${file.name} is ${Math.round(file.size / 1024 / 1024)} MB, over the ${MAX_BINARY_BYTES / 1024 / 1024} MB limit.`)
      const fileName = `${fileStem(plasmid.name)}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6)}${
        (file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') ? `.${(file.name.split('.').pop() ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')}` : ''
      }`
      await storage.folder.writeBinary(`plasmids/files/${fileName}`, file)
      const patch: Partial<Plasmid> = {
        file_name: fileName,
        original_name: file.name,
        mime: file.type || '',
        bytes: file.size,
      }
      const parsed = await readSequenceFile(file)
      let read = ''
      if (parsed) {
        const takeSequence = !plasmid.sequence && parsed.sequence.length > 0
        const takeFeatures = plasmid.features.length === 0 && parsed.features.length > 0
        if (takeSequence) {
          patch.sequence = parsed.sequence
          patch.length = parsed.sequence.length
          patch.circular = parsed.circular
        }
        if (takeFeatures) patch.features = parsed.features
        read = [takeSequence ? `${parsed.sequence.length} bases` : '', takeFeatures ? `${parsed.features.length} features` : ''].filter(Boolean).join(' and ')
      }
      if (input.current) input.current.value = ''
      onSaved(patch, `Filed as ${fileName}${read ? `, and read ${read} from it` : ''}.`)
    })
  }

  return (
    <section className="section" aria-labelledby="p-file">
      <div className="row-between">
        <h2 className="h2" id="p-file">
          Map or sequence file
        </h2>
        {canWrite && (
          <label className="btn" style={{ cursor: 'pointer' }}>
            {plasmid.file_name ? 'Replace' : 'Add a file'}
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              aria-label="Add a map or sequence file"
              style={{ display: 'none' }}
              disabled={busy}
              onChange={(e) => add(e.target.files?.[0])}
            />
          </label>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!plasmid.file_name ? (
        <p className="hint">
          A map image, a SnapGene <code>.dna</code> file, a GenBank or ApE export or a FASTA file. Everything but an image is read as well, so the sequence and the features arrive
          with it. The file is kept in the lab book folder, under <code>plasmids/files</code>.
        </p>
      ) : (
        <div className="stack">
          <p className="hint">
            <code>plasmids/files/{plasmid.file_name}</code>
            {plasmid.original_name && plasmid.original_name !== plasmid.file_name ? ` · ${plasmid.original_name}` : ''}
            {plasmid.bytes ? ` · ${Math.max(1, Math.round(plasmid.bytes / 1024))} KB` : ''}
          </p>
          {url && <img className="plasmid-image" src={url} alt={`Map of ${plasmid.name}`} />}
          {!url && plasmid.mime?.startsWith('image/') && <p className="hint">The image is in the folder on the {COMPUTER}.</p>}
        </div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ panels

function PlasmidFields({ plasmid, busy, onChange }: { plasmid: Plasmid; busy: boolean; onChange: (patch: Partial<Plasmid>) => void }) {
  const projects = useProjects().live
  const [name, setName] = useState(plasmid.name)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pl-name">Name</label>
        <input
          id="pl-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== plasmid.name && onChange({ name: name.trim() })}
        />
      </div>
      <div className="row-fields">
        <Num
          label="Length (bp)"
          value={plasmid.length}
          disabled={!!plasmid.sequence}
          hint={plasmid.sequence ? 'Taken from the sequence.' : undefined}
          onChange={(length) => onChange({ length })}
        />
        <Text label="Marker" value={plasmid.selection} onChange={(selection) => onChange({ selection })} />
      </div>
      <Text label="Source" value={plasmid.source} onChange={(source) => onChange({ source })} />
      <div className="field">
        <label id="pl-shape">Shape</label>
        <div className="choices" role="group" aria-labelledby="pl-shape">
          {[true, false].map((circular) => (
            <button key={String(circular)} type="button" aria-pressed={plasmid.circular === circular} disabled={busy} onClick={() => onChange({ circular })}>
              {circular ? 'Circular' : 'Linear'}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label id="pl-projects">Projects</label>
        <div className="choices wrap" role="group" aria-labelledby="pl-projects">
          {projects.map((p) => {
            const on = plasmid.project_ids.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() =>
                  onChange({
                    project_ids: on ? plasmid.project_ids.filter((x) => x !== p.id) : [...plasmid.project_ids, p.id],
                  })
                }
              >
                {p.name}
              </button>
            )
          })}
        </div>
        {projects.length === 0 && <p className="hint">No projects yet.</p>}
      </div>
      <div className="field">
        <label htmlFor="pl-notes">Notes</label>
        <textarea id="pl-notes" className="input" rows={5} defaultValue={plasmid.notes ?? ''} onBlur={(e) => onChange({ notes: e.target.value || null })} />
      </div>
    </div>
  )
}

function SequenceFields({ plasmid, onSave, busy }: { plasmid: Plasmid; onSave: (patch: Partial<Plasmid>) => void; busy: boolean }) {
  const [text, setText] = useState(plasmid.sequence ?? '')
  const [withFeatures, setWithFeatures] = useState(true)
  const parsed = useMemo(() => (/^[\s>A-Za-z]/.test(text) && /LOCUS|^>/m.test(text) ? parseSequenceFile(text) : null), [text])
  const bases = parsed ? parsed.sequence : cleanSequence(text)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pl-seq">Sequence</label>
        <textarea
          id="pl-seq"
          className="input mono"
          rows={12}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste bases, a FASTA entry or a whole GenBank file"
        />
        <p className="hint">
          {bases.length ? `${bases.length} bases · ${gcPercent(bases).toFixed(1)} % GC` : 'Nothing yet'}
          {parsed?.features.length ? ` · ${parsed.features.length} features in the file` : ''}
        </p>
      </div>
      {!!parsed?.features.length && (
        <label className="checkline">
          <input type="checkbox" checked={withFeatures} onChange={(e) => setWithFeatures(e.target.checked)} />
          Take the {parsed.features.length} features from the file, replacing what is on the map
        </label>
      )}
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            onSave({
              sequence: bases || null,
              length: bases ? bases.length : plasmid.length,
              ...(parsed ? { circular: parsed.circular } : {}),
              ...(parsed?.features.length && withFeatures ? { features: parsed.features } : {}),
            })
          }
        >
          Save
        </button>
        {plasmid.sequence && (
          <button className="btn" disabled={busy} onClick={() => setText('')}>
            Clear
          </button>
        )}
      </div>
      <p className="hint">A SnapGene .dna file cannot be pasted, because it is binary: import it on the plasmid list, or add it as the plasmid's file.</p>
    </div>
  )
}

function FeatureFields({ draft, features, length, onChange }: { draft: Feature; features: Feature[]; length: number; onChange: (f: Feature) => void }) {
  const set = (patch: Partial<Feature>) => onChange({ ...draft, ...patch })
  const site = isSiteKind(draft.kind)
  const codingFeatures = features.filter((f) => f.kind === 'cds' && f.id !== draft.id)
  const shown = placed(draft, features, length)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pf-name">Name</label>
        <input id="pf-name" className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="pf-kind">Kind</label>
        <select
          id="pf-kind"
          className="input"
          value={draft.kind}
          onChange={(e) => {
            const kind = e.target.value as FeatureKind
            const colourWasDefault = FEATURE_KINDS.some((k) => k.colour.toLowerCase() === draft.colour.toLowerCase())
            set({
              kind,
              ...(colourWasDefault ? { colour: FEATURE_KINDS.find((k) => k.id === kind)!.colour } : {}),
            })
          }}
        >
          {FEATURE_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      {site && codingFeatures.length > 0 && (
        <>
          <div className="field">
            <label htmlFor="pf-cds">In which coding sequence</label>
            <select id="pf-cds" className="input" value={draft.cds_id ?? ''} onChange={(e) => set({ cds_id: e.target.value || null })}>
              <option value="">Give a position in bases instead</option>
              {codingFeatures.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          {draft.cds_id && (
            <div className="field">
              <label htmlFor="pf-aa">Residue</label>
              <input
                id="pf-aa"
                className="input"
                type="number"
                min={1}
                value={draft.aa ?? ''}
                onChange={(e) =>
                  set({
                    aa: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
              />
              <p className="hint">{draft.aa ? `Residue ${draft.aa} is bases ${shown.start}–${shown.end}.` : 'Residue 1 is the first codon of that sequence.'}</p>
            </div>
          )}
        </>
      )}
      {!(site && draft.cds_id) && (
        <div className="row-fields">
          <div className="field">
            <label htmlFor="pf-start">{site ? 'Position' : 'From'}</label>
            <input
              id="pf-start"
              className="input"
              type="number"
              min={1}
              value={draft.start}
              onChange={(e) => {
                const start = Math.max(1, Number(e.target.value) || 1)
                set({ start, ...(site ? { end: start } : {}) })
              }}
            />
          </div>
          {!site && (
            <div className="field">
              <label htmlFor="pf-end">To</label>
              <input id="pf-end" className="input" type="number" min={1} value={draft.end} onChange={(e) => set({ end: Math.max(1, Number(e.target.value) || 1) })} />
            </div>
          )}
        </div>
      )}
      <div className="row-fields">
        <div className="field">
          <label id="pf-strand">Strand</label>
          <div className="choices" role="group" aria-labelledby="pf-strand">
            {([1, -1] as const).map((s) => (
              <button key={s} type="button" aria-pressed={draft.strand === s} onClick={() => set({ strand: s })}>
                {s === 1 ? 'Forward' : 'Reverse'}
              </button>
            ))}
          </div>
        </div>
        <ColourPicker value={draft.colour} onChange={(colour) => set({ colour })} />
      </div>
      {!site && length > 0 && draft.end < draft.start && <p className="hint">This feature runs over position 1, which is how a feature that crosses the origin is written.</p>}
      <div className="field">
        <label htmlFor="pf-note">Note</label>
        <textarea id="pf-note" className="input" rows={3} value={draft.note ?? ''} onChange={(e) => set({ note: e.target.value || null })} />
      </div>
    </div>
  )
}

function EnzymePicker({ chosen, enzymes, onChange }: { chosen: string[]; enzymes: Enzyme[]; onChange: (names: string[]) => void }) {
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const shown = enzymes.filter((e) => !q || e.name.toLowerCase().includes(q) || e.site.toLowerCase().includes(q))
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="pe-find">Search</label>
        <input id="pe-find" className="input" value={find} placeholder="Name or site" onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className="actions">
        <button className="btn" onClick={() => onChange([])}>
          None
        </button>
        <button className="btn" onClick={() => onChange(enzymes.map((e) => e.name))}>
          All {enzymes.length}
        </button>
      </div>
      <div className="enzyme-list">
        {shown.map((e) => (
          <label key={e.name} className="checkline">
            <input type="checkbox" checked={chosen.includes(e.name)} onChange={(ev) => onChange(ev.target.checked ? [...chosen, e.name] : chosen.filter((n) => n !== e.name))} />
            <span className="grow">
              <strong className="keepcase">{e.name}</strong> <small className="mono muted">{enzymeNotation(e)}</small>
            </span>
            <small className="muted">{e.group === 'blunt' ? 'blunt' : `${e.group} overhang`}</small>
          </label>
        ))}
      </div>
      <p className="hint">
        Cut positions are worked out from the sequence, on both strands, and over the origin on a circular plasmid. The repository itself is in{' '}
        <Link to="/settings/enzymes" className="linkbtn">
          Settings → Restriction enzymes
        </Link>
        .
      </p>
    </div>
  )
}

function PrimerPicker({ primers, picked, plasmid, onChange }: { primers: Primer[]; picked: string[] | null; plasmid: Plasmid; onChange: (picked: string[] | null) => void }) {
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const shown = primers.filter((p) => !q || `${p.name} ${p.sequence} ${p.binds ?? ''}`.toLowerCase().includes(q))
  return (
    <div className="stack">
      <div className="actions">
        <button className="btn" aria-pressed={!picked} onClick={() => onChange(null)}>
          Search the repository
        </button>
        <button className="btn" aria-pressed={!!picked} onClick={() => onChange(picked ?? [])}>
          Choose by hand
        </button>
      </div>
      <p className="hint">
        {picked
          ? 'Only the primers ticked below are shown, whether they bind or not.'
          : 'Every primer in the repository is searched against this sequence, and the ones that bind are shown.'}
      </p>
      {picked && (
        <>
          <div className="field">
            <label htmlFor="pp-find">Search</label>
            <input id="pp-find" className="input" value={find} placeholder="Name or sequence" onChange={(e) => setFind(e.target.value)} />
          </div>
          <div className="enzyme-list">
            {shown.map((p) => {
              const hits = bindings(p.sequence, plasmid)
              return (
                <label key={p.id} className="checkline">
                  <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                  <span className="grow">
                    <strong>{p.name}</strong> <small className="mono muted">{p.sequence.slice(0, 24)}</small>
                  </span>
                  <small className="muted">{hits.length ? `binds at ${hits.map((h) => h.at).join(', ')}` : 'does not bind'}</small>
                </label>
              )
            })}
            {shown.length === 0 && <p className="hint">No primers in the repository yet.</p>}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Twelve colours from the app's own palette, and Custom for anything else.
 * Custom opens the system colour picker; a colour that is not one of the
 * twelve shows Custom as chosen.
 */
function ColourPicker({ value, onChange }: { value: string; onChange: (colour: string) => void }) {
  const [custom, setCustom] = useState(() => !FEATURE_PALETTE.some((c) => c.hex.toLowerCase() === value.toLowerCase()))
  const isCustom = custom || !FEATURE_PALETTE.some((c) => c.hex.toLowerCase() === value.toLowerCase())
  return (
    <div className="field">
      <label id="pf-colour">Colour</label>
      <div className="swatches" role="radiogroup" aria-labelledby="pf-colour">
        {FEATURE_PALETTE.map((c) => (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-checked={!isCustom && c.hex.toLowerCase() === value.toLowerCase()}
            aria-label={c.name}
            title={c.name}
            className="swatch"
            style={{ background: c.hex }}
            onClick={() => {
              setCustom(false)
              onChange(c.hex)
            }}
          />
        ))}
        <button type="button" role="radio" aria-checked={isCustom} className="btn sm" onClick={() => setCustom(true)}>
          Custom
        </button>
      </div>
      {isCustom && <input className="input" type="color" aria-label="Custom colour" value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  )
}
