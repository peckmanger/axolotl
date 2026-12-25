import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { countText, entriesOf, restoredRow } from '../domain/archive'
import { useAction } from '../lib/useAction'
import { citeLine, toPaper } from '../domain/papers'
import { purgePaper } from '../papers/usePapers'
import type { Storage } from '../storage/storage'
import type { Kind, Row } from '../storage/kinds'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'

// Settings → Archive (V2.29.0): a section per kind, tick what you want, and
// put it back or delete it for good. Deleting for good is only here, and only
// behind a confirmation, because it is the one action in the app that cannot
// be undone.

const niceDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const joined = (...xs: (string | number | null | undefined)[]) => xs.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' · ')
const text = (row: Row, key: string) => (typeof row[key] === 'string' ? (row[key] as string) : '')

interface Section {
  kind: Kind
  label: string
  /** What the section says when it is empty. */
  blurb: string
  describe: (row: Row) => { title: string; detail: string; to?: string }
  /** Where more than the record itself has to go. */
  purge?: (storage: Storage, row: Row) => Promise<void>
  /** Why this kind is only ever hidden, never removed. Hides "delete for good". */
  kept?: string
}

/**
 * Every kind that can end up in the archive. Runs and run entries are not
 * here on purpose: the lab book is a record, and a record you can delete is
 * not one.
 */
const SECTIONS: Section[] = [
  {
    kind: 'recipes',
    label: 'Recipes',
    blurb: 'Archive a recipe from its own page, or right-click it in the recipe book.',
    describe: (r) => ({ title: text(r, 'name'), detail: joined(text(r, 'kind'), `${r.volume ?? ''} ${text(r, 'volume_unit')}`.trim()), to: `/recipes/${r.id}` }),
  },
  {
    kind: 'reagents',
    label: 'Reagents',
    blurb: 'Reagents you retired from the shelf.',
    describe: (r) => ({ title: text(r, 'name'), detail: joined(text(r, 'category'), text(r, 'supplier'), text(r, 'catalogue_no')), to: `/reagents/${r.id}` }),
  },
  {
    kind: 'reagent_lots',
    label: 'Reagent lots',
    blurb: 'Lots you retired.',
    describe: (l) => ({ title: `Lot ${text(l, 'lot_no') || '—'}`, detail: joined(text(l, 'status'), text(l, 'expires_on') && `expires ${text(l, 'expires_on')}`) }),
  },
  {
    kind: 'plasmids',
    label: 'Plasmids',
    blurb: 'Archive a plasmid from its own page.',
    describe: (p) => ({ title: text(p, 'name'), detail: joined(p.length ? `${p.length} bp` : null, text(p, 'selection')), to: `/plasmids/${p.id}` }),
  },
  {
    kind: 'primers',
    label: 'Primers',
    blurb: 'Archive a primer from its own page.',
    describe: (p) => ({ title: text(p, 'name'), detail: text(p, 'sequence').slice(0, 30), to: `/primers/${p.id}` }),
  },
  {
    kind: 'instruments',
    label: 'Instruments',
    blurb: 'Machines you retired.',
    describe: (i) => ({ title: text(i, 'name'), detail: joined(text(i, 'type'), text(i, 'model'), text(i, 'location')) }),
  },
  {
    kind: 'culture_lines',
    label: 'Cultures',
    blurb: 'Culture lines you removed. A discarded line is not here: it keeps its log under Cultures.',
    describe: (c) => ({ title: text(c, 'name'), detail: joined(text(c, 'organism'), text(c, 'strain')), to: `/cultures/${c.id}` }),
  },
  {
    kind: 'samples',
    label: 'Samples',
    blurb: 'Tubes you removed.',
    describe: (s) => ({ title: joined(text(s, 'code'), text(s, 'name')) || 'Sample', detail: joined(text(s, 'kind'), text(s, 'position')), to: `/samples/${s.id}` }),
  },
  {
    kind: 'mice',
    label: 'Mice',
    blurb: 'Mice you took off the list. Their numbers and their history stay.',
    describe: (m) => ({ title: `M-${String(Number(m.number) || 0).padStart(4, '0')}`, detail: joined(text(m, 'strain'), text(m, 'lab_no') && `lab no. ${text(m, 'lab_no')}`), to: `/mice/${m.id}` }),
    kept: 'A mouse is a record the animal facility may be asked about, so it is only ever hidden here, never removed.',
  },
  {
    kind: 'mouse_cages',
    label: 'Cages',
    blurb: 'Cages you closed.',
    describe: (c) => ({ title: `C-${String(Number(c.number) || 0).padStart(3, '0')}`, detail: joined(text(c, 'name'), text(c, 'location')) }),
    kept: 'A cage is named in the history of every mouse that lived in it, so it stays.',
  },
  {
    kind: 'sample_boxes',
    label: 'Sample boxes',
    blurb: 'Boxes you removed.',
    describe: (b) => ({ title: text(b, 'name'), detail: joined(text(b, 'rows') && `${b.rows}×${b.columns}`, text(b, 'notes')) }),
  },
  {
    kind: 'storage_units',
    label: 'Freezers and fridges',
    blurb: 'Units you removed.',
    describe: (u) => ({ title: text(u, 'name'), detail: joined(text(u, 'type'), text(u, 'location')) }),
  },
  {
    kind: 'notes',
    label: 'Notes',
    blurb: 'Notes you deleted.',
    describe: (n) => ({ title: text(n, 'title') || 'Untitled note', detail: joined(text(n, 'category'), text(n, 'body').slice(0, 60)), to: `/notes/${n.id}` }),
  },
  {
    kind: 'papers',
    label: 'Papers',
    blurb: 'Papers you deleted. Deleting one for good also deletes its PDF and annotations from the lab book folder.',
    describe: (p) => ({ title: text(p, 'title') || 'Untitled paper', detail: joined(citeLine(toPaper(p)), p.file ? 'with PDF' : null) }),
    purge: (storage, p) => purgePaper(storage, toPaper(p)),
  },
  {
    kind: 'tasks',
    label: 'To-dos',
    blurb: 'To-dos you deleted.',
    describe: (t) => ({ title: text(t, 'title'), detail: joined(text(t, 'due') && `due ${text(t, 'due')}`, t.done ? 'done' : null) }),
  },
  {
    kind: 'calendar_events',
    label: 'Calendar entries',
    blurb: 'Entries you deleted.',
    describe: (e) => ({ title: text(e, 'title'), detail: joined(text(e, 'day'), text(e, 'time')) }),
  },
]

export function ArchiveScreen() {
  const [open, setOpen] = useState<Kind | null>(null)
  return (
    <section className="section" aria-labelledby="s-archive-all">
      <h2 className="h2" id="s-archive-all">
        Archived and deleted
      </h2>
      <p className="hint">
        Everything you have archived or deleted, by kind. Tick what you want and put it back, or delete it for good — which is offered only here, and cannot be
        undone. Experiments and runs are not listed: the lab book keeps what it recorded, and a protocol a run used keeps its own copy.
      </p>
      {SECTIONS.map((s) => (
        <KindSection key={s.kind} section={s} open={open === s.kind} onToggle={() => setOpen(open === s.kind ? null : s.kind)} />
      ))}
    </section>
  )
}

function KindSection({ section, open, onToggle }: { section: Section; open: boolean; onToggle: () => void }) {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite(section.kind)
  const { busy, error, run } = useAction()
  const records = useRecords(section.kind, { includeDeleted: true })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const entries = useMemo(() => entriesOf(section.kind, records.map((r) => r.data), section.describe), [records, section])

  const toggle = (id: string) =>
    setPicked((was) => {
      const next = new Set(was)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const chosen = entries.filter((e) => picked.has(e.id))

  const putBack = () =>
    run(async () => {
      for (const e of chosen) await storage.save(section.kind, restoredRow(e.row))
      setPicked(new Set())
    })

  const deleteForGood = () => {
    const what = chosen.length === 1 ? `“${chosen[0].title}”` : `${chosen.length} ${section.label.toLowerCase()}`
    if (!confirm(`Delete ${what} for good? This cannot be undone.`)) return
    void run(async () => {
      for (const e of chosen) {
        try {
          await (section.purge ? section.purge(storage, e.row) : storage.purge(section.kind, [e.id]))
        } catch {
          // The server would not let it go — another device has not caught up,
          // or something still points at it. Keep it hidden, which is what
          // deleted_at is for, and say so.
          await storage.save(section.kind, { ...e.row, deleted_at: e.when ?? new Date().toISOString() })
          throw new Error(`${e.title} could not be removed from the server, so it stays here, hidden. Try again once the other device has synced.`)
        }
      }
      setPicked(new Set())
    })
  }

  if (entries.length === 0) return null

  return (
    <div className="card">
      <div className="card-head">
        <button className="linkbtn strong" aria-expanded={open} onClick={onToggle}>
          {section.label}
        </button>
        <span className="muted">{countText(entries)}</span>
      </div>
      {open && (
        <>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {!canWrite && reason && <p className="hint">{reason}</p>}
          {entries.map((e) => (
            <label className="row" key={e.id}>
              <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} aria-label={e.title} />
              <span className="grow">
                {e.to && e.state === 'archived' ? (
                  <Link className="strong" to={e.to}>
                    {e.title}
                  </Link>
                ) : (
                  <span className="strong">{e.title}</span>
                )}
                {e.detail && <small className="muted block">{e.detail}</small>}
              </span>
              <span className={`tag ${e.state === 'archived' ? 'idle' : 'warn'}`}>{e.state === 'archived' ? 'archived' : 'deleted'}</span>
              <span className="muted num nowrap">{niceDay(e.when)}</span>
            </label>
          ))}
          <div className="actions">
            <button className="btn" disabled={!canWrite || busy || !chosen.length} onClick={() => void putBack()}>
              Put back{chosen.length ? ` (${chosen.length})` : ''}
            </button>
            {!section.kept && (
              <button className="btn danger" disabled={!canWrite || busy || !chosen.length} onClick={deleteForGood}>
                Delete for good{chosen.length ? ` (${chosen.length})` : ''}
              </button>
            )}
          </div>
          <p className="hint">{section.kept ?? section.blurb}</p>
        </>
      )}
    </div>
  )
}
