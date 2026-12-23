import { LabShare, useLabMark } from '../lab/LabShare'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CHEMICALS, searchMw, type Chemical, type MwHit } from '../domain/chemicals'
import {
  CATEGORIES,
  DEFAULT_WARN_DAYS,
  LOT_STATUSES,
  expiryAlerts,
  expiryText,
  localToday,
  lotExpiry,
  lotRow,
  lotsOf,
  newLot,
  newReagent,
  reagentRow,
  searchReagents,
  toLotUse,
  type ExpiryLevel,
  type LotExpiry,
  type Reagent,
  type ReagentCategory,
  type ReagentLot,
} from '../domain/reagents'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { snapshotOf } from '../domain/runs'
import { useRuns } from '../runs/useRuns'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { useReagents } from './useReagents'
import { Suggest } from './Suggest'

// The reagent shelf: what you keep, each bottle (lot) of it, and what is
// about to expire. A lot picked during a run is recorded in the lab book, so
// a reagent's page also lists the runs that used each lot.

const TAG: Record<ExpiryLevel, string> = { ok: 'ok', soon: 'live', expired: 'warn', unknown: 'idle', finished: 'idle' }
const catLabel = (c: ReagentCategory) => CATEGORIES.find((x) => x.id === c)?.label ?? c
const statusLabel = (s: ReagentLot['status']) => LOT_STATUSES.find((x) => x.id === s)?.label ?? s
const mwText = (mw: number, approx?: boolean) => `${approx ? '≈ ' : ''}${mw >= 1000 ? Math.round(mw).toLocaleString('en-GB') : mw.toFixed(2)} g/mol`

export function ExpiryTag({ x }: { x: LotExpiry }) {
  return <span className={`tag ${TAG[x.level]}`}>{expiryText(x)}</span>
}

/** The worst lot of a reagent that is still in stock, for the list. */
function worstOf(r: Reagent, lots: ReagentLot[], today: string): LotExpiry | null {
  const live = lotsOf(r.id, lots).filter((l) => l.status !== 'finished')
  let worst: LotExpiry | null = null
  for (const l of live) {
    const x = lotExpiry(l, today, r.warn_days)
    if (x.daysLeft === null) continue
    if (!worst || worst.daysLeft === null || x.daysLeft < worst.daysLeft) worst = x
  }
  return worst
}

type Tab = 'mine' | 'expiring' | 'library'
type Sort = 'name' | 'expiry' | 'category'

// ------------------------------------------------------------------ the list

export function ReagentsPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('reagents')
  const { reagents, lots } = useReagents()
  const mark = useLabMark('reagents')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('mine')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<'all' | ReagentCategory>('all')
  const [sort, setSort] = useState<Sort>('name')
  const today = localToday()
  const alerts = useMemo(() => expiryAlerts(reagents, lots, today), [reagents, lots, today])

  const shown = useMemo(() => {
    let list = q.trim() ? searchReagents(q, reagents, 500) : reagents.slice().sort((a, b) => a.name.localeCompare(b.name))
    if (cat !== 'all') list = list.filter((r) => r.category === cat)
    if (sort === 'category') list = list.slice().sort((a, b) => catLabel(a.category).localeCompare(catLabel(b.category)) || a.name.localeCompare(b.name))
    if (sort === 'expiry') {
      const left = (r: Reagent) => worstOf(r, lots, today)?.daysLeft ?? Number.MAX_SAFE_INTEGER
      list = list.slice().sort((a, b) => left(a) - left(b) || a.name.localeCompare(b.name))
    }
    return list
  }, [reagents, lots, q, cat, sort, today])

  const create = (fields: Partial<Reagent> = {}, name = 'New reagent') =>
    run(async () => {
      const r = newReagent(name, fields)
      await storage.save('reagents', reagentRow(r))
      navigate(`/reagents/${r.id}${fields.mw ? '' : '?edit=1'}`)
    })

  return (
    <>
      <PageHead
        crumb="Reagents"
        title="Reagents"
        actions={
          canWrite && (
            <button className="btn primary" disabled={busy} onClick={() => void create()}>
              New reagent
            </button>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}
        {alerts.length > 0 && tab !== 'expiring' && (
          <p className="notice">
            {alerts.filter((a) => a.expiry.level === 'expired').length > 0 && `${alerts.filter((a) => a.expiry.level === 'expired').length} expired · `}
            {alerts.filter((a) => a.expiry.level === 'soon').length} expiring soon.{' '}
            <button className="linkbtn" onClick={() => setTab('expiring')}>
              Show them
            </button>
          </p>
        )}
        <Tabs
          tabs={[
            { id: 'mine' as const, label: 'My reagents', count: reagents.length },
            { id: 'expiring' as const, label: 'Expiring', count: alerts.length },
            { id: 'library' as const, label: 'Chemical library', count: CHEMICALS.length },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'mine' && (
          <>
            <div className="filterbar">
              <input className="input grow" type="search" aria-label="Search reagents" placeholder="Search name, supplier, catalogue no." value={q} onChange={(e) => setQ(e.target.value)} />
              <select className="input" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value as 'all' | ReagentCategory)}>
                <option value="all">Any category</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select className="input" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="name">Sort: Name</option>
                <option value="expiry">Sort: Expires first</option>
                <option value="category">Sort: Category</option>
              </select>
            </div>
            {shown.length === 0 ? (
              <Empty title={reagents.length ? 'Nothing matches' : 'No reagents yet'}>
                {reagents.length
                  ? 'Try another search.'
                  : 'Add what you keep on the shelf, then each bottle as a lot with its number and expiry. A chemical from the library comes with its molar mass.'}
              </Empty>
            ) : (
              <section className="section" aria-label="Reagents">
                {shown.map((r) => {
                  const mine = lotsOf(r.id, lots)
                  const open = mine.filter((l) => l.status === 'in_use').length
                  const stock = mine.filter((l) => l.status === 'in_stock').length
                  const worst = worstOf(r, lots, today)
                  return (
                    <Link className="row link" key={r.id} to={`/reagents/${r.id}`}>
                      <span className="grow">
                        <span className="strong">{r.name}</span>
                        {mark(r.id)}
                        <small className="muted block">
                          {[catLabel(r.category), r.supplier, r.catalogue_no, r.mw ? mwText(r.mw) : null].filter(Boolean).join(' · ')}
                        </small>
                      </span>
                      <span className="muted nowrap num">
                        {mine.length === 0 ? 'no lots' : [open && `${open} open`, stock && `${stock} unopened`].filter(Boolean).join(' · ') || 'all used up'}
                      </span>
                      {worst && (worst.level === 'soon' || worst.level === 'expired') && <ExpiryTag x={worst} />}
                    </Link>
                  )
                })}
              </section>
            )}
          </>
        )}

        {tab === 'expiring' &&
          (alerts.length === 0 ? (
            <Empty title="Nothing about to expire">Lots that expire within a reagent&rsquo;s warning time ({DEFAULT_WARN_DAYS} days unless you change it), or already have, are listed here.</Empty>
          ) : (
            <section className="section" aria-label="Expiring lots">
              {alerts.map((a) => (
                <Link className="row link" key={a.lot.id} to={`/reagents/${a.reagent.id}`}>
                  <span className="grow">
                    <span className="strong">{a.reagent.name}</span>
                    <small className="muted block">
                      Lot {a.lot.lot_no} · {statusLabel(a.lot.status)}
                      {a.lot.location ? ` · ${a.lot.location}` : ''}
                    </small>
                  </span>
                  <span className="num muted nowrap">{a.expiry.day}</span>
                  <ExpiryTag x={a.expiry} />
                </Link>
              ))}
            </section>
          ))}

        {tab === 'library' && <Library reagents={reagents} canWrite={canWrite} busy={busy} onAdd={(ch) => void create({ mw: ch.mw, formula: ch.formula ?? null, category: ch.group === 'protein' ? 'biological' : 'chemical' }, ch.name)} />}
      </div>
    </>
  )
}

function Library({ reagents, canWrite, busy, onAdd }: { reagents: Reagent[]; canWrite: boolean; busy: boolean; onAdd: (c: Chemical) => void }) {
  const [q, setQ] = useState('')
  const mine = new Set(reagents.map((r) => r.name.trim().toLowerCase()))
  const needle = q.trim().toLowerCase()
  const list = needle ? CHEMICALS.filter((c) => [c.name, c.formula ?? '', ...(c.aka ?? []), c.group].some((s) => s.toLowerCase().includes(needle))) : CHEMICALS
  return (
    <>
      <p className="hint">
        Common chemicals and biologicals with their molar masses. The molarity calculator searches this list and your own reagents. Add one to your reagents to track its lots, or to use the mass of the form you
        actually have (a hydrate, a salt).
      </p>
      <div className="filterbar">
        <input className="input grow" type="search" aria-label="Search the chemical library" placeholder="Search name, formula or abbreviation" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <table className="tbl chem-table">
        <thead>
          <tr>
            <th>Name</th>
            <th className="hide-phone">Formula</th>
            <th className="num">Molar mass</th>
            {canWrite && <th aria-label="Add" />}
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.name}>
              <td>
                <span className="strong">{c.name}</span>
                {c.aka?.length ? <small className="muted block">{c.aka.join(', ')}</small> : null}
              </td>
              <td className="hide-phone keepcase">{c.formula ?? '—'}</td>
              <td className="num nowrap">{mwText(c.mw, c.approx)}</td>
              {canWrite && (
                <td className="nowrap">
                  {mine.has(c.name.toLowerCase()) ? (
                    <span className="muted">On your shelf</span>
                  ) : (
                    <button className="btn sm" disabled={busy} onClick={() => onAdd(c)} aria-label={`Add ${c.name} to my reagents`}>
                      Add
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {list.length === 0 && <p className="hint">Not in the library. Add it as a reagent of your own with its molar mass, and the calculator finds it from then on.</p>}
    </>
  )
}

// ------------------------------------------------------------------ one reagent

export function ReagentPage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('reagents')
  const { reagents, lots } = useReagents()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const runs = useRuns()
  const [params] = useSearchParams()
  const [panel, setPanel] = useState<'details' | 'lot' | null>(() => (params.get('edit') ? 'details' : null))
  const [lotDraft, setLotDraft] = useState<ReagentLot | null>(null)
  const today = localToday()

  const reagent = reagents.find((r) => r.id === id)
  if (!reagent)
    return (
      <>
        <PageHead crumb="Reagents" title="Not found" />
        <div className="page">
          <Empty title="No such reagent">
            <Link to="/reagents" className="linkbtn">
              All reagents
            </Link>
          </Empty>
        </div>
      </>
    )

  const mine = lotsOf(reagent.id, lots)
  const saveLot = (lot: ReagentLot) => run(() => storage.save('reagent_lots', lotRow(lot)))

  // Every time a run recorded one of this reagent's lots, newest first.
  const uses = runs.flatMap((v) =>
    v.entries
      .filter((e) => e.kind === 'value' && e.body.kind === 'lot' && (e.body.reagent_id === reagent.id || mine.some((l) => l.id === e.body.lot_id)))
      .map((e) => ({ run: v.run, use: toLotUse(e.body)!, at: e.recorded_at })),
  )
  uses.sort((a, b) => b.at.localeCompare(a.at))

  return (
    <>
      <PageHead
        crumb={`Reagents · ${catLabel(reagent.category)}`}
        title={reagent.name}
        actions={
          canWrite && (
            <button className="btn" onClick={() => setPanel('details')}>
              Details
            </button>
          )
        }
      />
      <div className="page wide">
        <LabShare kind="reagents" id={reagent.id} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}

        <dl className="kv reagent-kv">
          {reagent.supplier && (
            <>
              <dt>Supplier</dt>
              <dd>{reagent.supplier}</dd>
            </>
          )}
          {reagent.catalogue_no && (
            <>
              <dt>Catalogue no.</dt>
              <dd className="num">{reagent.catalogue_no}</dd>
            </>
          )}
          {reagent.mw && (
            <>
              <dt>Molar mass</dt>
              <dd className="num keepcase">
                {mwText(reagent.mw)}
                {reagent.formula ? ` · ${reagent.formula}` : ''}
              </dd>
            </>
          )}
          {reagent.cas && (
            <>
              <dt>CAS</dt>
              <dd className="num">{reagent.cas}</dd>
            </>
          )}
          {(reagent.storage || reagent.location) && (
            <>
              <dt>Kept</dt>
              <dd className="keepcase">{[reagent.storage, reagent.location].filter(Boolean).join(' · ')}</dd>
            </>
          )}
          <dt>Warn</dt>
          <dd>{reagent.warn_days} days before a lot expires</dd>
        </dl>
        {reagent.notes && <p className="prewrap">{reagent.notes}</p>}

        <section className="section" aria-labelledby="r-lots">
          <div className="section-head">
            <h2 className="h2" id="r-lots">
              Lots
            </h2>
            {canWrite && (
              <button
                className="btn sm"
                disabled={busy}
                onClick={() => {
                  setLotDraft(newLot(reagent, today))
                  setPanel('lot')
                }}
              >
                Add lot
              </button>
            )}
          </div>
          {mine.length === 0 ? (
            <p className="hint">No lots yet. Add each bottle or batch with its lot number and expiry date, and a run can record which one it used.</p>
          ) : (
            mine.map((l) => {
              const x = lotExpiry(l, today, reagent.warn_days)
              return (
                <div className={`row lot-row${l.status === 'finished' ? ' muted' : ''}`} key={l.id}>
                  <span className="grow">
                    <span className="strong num">Lot {l.lot_no || '—'}</span>
                    <small className="muted block">
                      {[statusLabel(l.status), l.opened_on && `opened ${l.opened_on}`, x.day && `${x.why === 'opened' ? 'use by' : 'expires'} ${x.day}`, l.amount, l.location, l.supplier !== reagent.supplier && l.supplier]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {l.status !== 'finished' && <ExpiryTag x={x} />}
                  {canWrite && (
                    <span className="actions tight nowrap">
                      {l.status === 'in_stock' && (
                        <button className="linkbtn" disabled={busy} onClick={() => void saveLot({ ...l, status: 'in_use', opened_on: l.opened_on ?? today })}>
                          Open it
                        </button>
                      )}
                      {l.status === 'in_use' && (
                        <button className="linkbtn" disabled={busy} onClick={() => void saveLot({ ...l, status: 'finished' })}>
                          Used up
                        </button>
                      )}
                      <button
                        className="linkbtn"
                        disabled={busy}
                        onClick={() => {
                          setLotDraft(l)
                          setPanel('lot')
                        }}
                      >
                        Edit
                      </button>
                    </span>
                  )}
                </div>
              )
            })
          )}
        </section>

        <section className="section" aria-labelledby="r-runs">
          <h2 className="h2" id="r-runs">
            Used in runs
          </h2>
          {uses.length === 0 ? (
            <p className="hint">When a run reaches a reagent step for this reagent and you pick the lot, the run is listed here.</p>
          ) : (
            uses.map((u, i) => (
              <Link className="row link" key={`${u.run.id}-${i}`} to={`/runs/${u.run.id}`}>
                <span className="num nowrap">{u.at.slice(0, 10)}</span>
                <span className="grow">{snapshotOf(u.run).name}</span>
                <span className="num">Lot {u.use.lot_no}</span>
                {u.use.expired && <span className="tag warn">past its date</span>}
              </Link>
            ))
          )}
        </section>
      </div>

      {panel === 'details' && (
        <SidePanel title={reagent.name} onClose={() => setPanel(null)}>
          <ReagentFields
            reagent={reagent}
            busy={busy}
            onSave={(r) => void run(() => storage.save('reagents', reagentRow(r))).then(() => setPanel(null))}
            onRetire={() => {
              if (!confirm(`Remove ${reagent.name}? Runs that used its lots keep their record.`)) return
              void run(async () => {
                for (const l of mine) await storage.save('reagent_lots', lotRow({ ...l, deleted_at: new Date().toISOString() }))
                await storage.save('reagents', reagentRow({ ...reagent, deleted_at: new Date().toISOString() }))
                navigate('/reagents')
              })
            }}
          />
        </SidePanel>
      )}
      {panel === 'lot' && lotDraft && (
        <SidePanel
          title={lotDraft.lot_no ? `Lot ${lotDraft.lot_no}` : 'New lot'}
          onClose={() => {
            setPanel(null)
            setLotDraft(null)
          }}
        >
          <LotFields lot={lotDraft} onChange={setLotDraft} />
          <div className="actions">
            <button
              className="btn primary"
              disabled={busy || !lotDraft.lot_no.trim()}
              onClick={() =>
                void saveLot({ ...lotDraft, lot_no: lotDraft.lot_no.trim() }).then(() => {
                  setPanel(null)
                  setLotDraft(null)
                })
              }
            >
              Save
            </button>
            {mine.some((l) => l.id === lotDraft.id) && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  void saveLot({ ...lotDraft, deleted_at: new Date().toISOString() }).then(() => {
                    setPanel(null)
                    setLotDraft(null)
                  })
                }
              >
                Delete lot
              </button>
            )}
          </div>
        </SidePanel>
      )}
    </>
  )
}

const fid = (label: string) => `rf-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

function Text({ label, value, onChange, type = 'text', hint, placeholder }: { label: string; value: string | null; onChange: (v: string | null) => void; type?: string; hint?: string; placeholder?: string }) {
  return (
    <div className="field">
      <label htmlFor={fid(label)}>{label}</label>
      <input id={fid(label)} className="input" type={type} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

function Num({ label, value, onChange, hint }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: string }) {
  return (
    <div className="field">
      <label htmlFor={fid(label)} className="keepcase">
        {label}
      </label>
      <input id={fid(label)} className="input num" type="number" step="any" min={0} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

/** A draft of the reagent; nothing is saved until Save, so a half-typed name never reaches the folder. */
function ReagentFields({ reagent, busy, onSave, onRetire }: { reagent: Reagent; busy: boolean; onSave: (r: Reagent) => void; onRetire: () => void }) {
  const [d, setD] = useState(reagent)
  const set = (patch: Partial<Reagent>) => setD((x) => ({ ...x, ...patch }))
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="rf-name">Name</label>
        {/* Searches the chemical library as you type; picking a match fills in
            its molar mass and formula, which you can still change. */}
        <Suggest<MwHit>
          id="rf-name"
          value={d.name}
          onText={(name) => set({ name })}
          options={searchMw(d.name)}
          keyOf={(h) => h.name}
          render={(h) => ({ title: h.name, detail: [h.formula, h.detail].filter(Boolean).join(' · '), end: <span className="num nowrap keepcase">{mwText(h.mw, h.approx)}</span> })}
          onPick={(h) => set({ name: h.name, mw: h.mw, formula: h.formula ?? d.formula, ...(h.detail === 'protein' ? { category: 'biological' as ReagentCategory } : {}) })}
          placeholder="Start typing, e.g. Tris, HEPES, DTT"
        />
        <p className="hint">Pick a match from the chemical library and its molar mass is filled in.</p>
      </div>
      <div className="field">
        <label htmlFor="rf-category">Category</label>
        <select id="rf-category" className="input" value={d.category} onChange={(e) => set({ category: e.target.value as ReagentCategory })}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="row-fields">
        <Text label="Supplier" value={d.supplier} onChange={(supplier) => set({ supplier })} placeholder="e.g. Sigma, NEB" />
        <Text label="Catalogue no." value={d.catalogue_no} onChange={(catalogue_no) => set({ catalogue_no })} />
      </div>
      <div className="row-fields">
        <Num label="Molar mass (g/mol)" value={d.mw} onChange={(mw) => set({ mw })} hint="For the molarity calculator. Use the mass of the form you have." />
        <Text label="Formula" value={d.formula} onChange={(formula) => set({ formula })} />
      </div>
      <div className="row-fields">
        <Text label="CAS number" value={d.cas} onChange={(cas) => set({ cas })} />
        <Text label="Storage" value={d.storage} onChange={(storage) => set({ storage })} placeholder="e.g. −20 °C, RT, dark" />
      </div>
      <div className="row-fields">
        <Text label="Location" value={d.location} onChange={(location) => set({ location })} placeholder="e.g. Freezer 2, shelf B" />
        <Num label="Warn days before expiry" value={d.warn_days} onChange={(w) => set({ warn_days: w === null ? DEFAULT_WARN_DAYS : Math.max(0, Math.min(365, Math.round(w))) })} />
      </div>
      <div className="field">
        <label htmlFor="rf-notes">Notes</label>
        <textarea id="rf-notes" className="input" rows={4} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !d.name.trim()} onClick={() => onSave({ ...d, name: d.name.trim() })}>
          Save
        </button>
        <button className="btn" disabled={busy} onClick={onRetire}>
          Remove reagent
        </button>
      </div>
    </div>
  )
}

function LotFields({ lot, onChange }: { lot: ReagentLot; onChange: (l: ReagentLot) => void }) {
  const set = (patch: Partial<ReagentLot>) => onChange({ ...lot, ...patch })
  return (
    <div className="stack">
      <div className="row-fields">
        <Text label="Lot number" value={lot.lot_no} onChange={(v) => set({ lot_no: v ?? '' })} />
        <Text label="Supplier" value={lot.supplier} onChange={(supplier) => set({ supplier })} />
      </div>
      <div className="field">
        <label id="lf-status">Status</label>
        <div className="choices" role="group" aria-labelledby="lf-status">
          {LOT_STATUSES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={lot.status === s.id}
              onClick={() => set({ status: s.id, opened_on: s.id === 'in_use' ? (lot.opened_on ?? localToday()) : lot.opened_on })}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="row-fields">
        <Text label="Received" type="date" value={lot.received_on} onChange={(received_on) => set({ received_on })} />
        <Text label="Opened" type="date" value={lot.opened_on} onChange={(opened_on) => set({ opened_on })} />
      </div>
      <div className="row-fields">
        <Text label="Expires" type="date" value={lot.expires_on} onChange={(expires_on) => set({ expires_on })} hint="The date on the label." />
        <Num
          label="Use within (days of opening)"
          value={lot.use_within_days}
          onChange={(v) => set({ use_within_days: v && v > 0 ? Math.round(v) : null })}
          hint="Optional. The lot then expires at whichever comes first."
        />
      </div>
      <div className="row-fields">
        <Text label="Amount" value={lot.amount} onChange={(amount) => set({ amount })} placeholder="e.g. 500 g, 100 µL" />
        <Text label="Location" value={lot.location} onChange={(location) => set({ location })} />
      </div>
      <div className="field">
        <label htmlFor="lf-notes">Notes</label>
        <textarea id="lf-notes" className="input" rows={3} value={lot.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Today

/** Lots that are expired or about to, for the Today page. Nothing at all when there are none. */
export function ExpiringLots() {
  const { reagents, lots } = useReagents()
  const today = localToday()
  const alerts = expiryAlerts(reagents, lots, today)
  if (!alerts.length) return null
  return (
    <section className="section" aria-labelledby="today-expiring">
      <h2 className="h2" id="today-expiring">
        Reagents expiring
      </h2>
      {alerts.slice(0, 6).map((a) => (
        <Link className="row link" key={a.lot.id} to={`/reagents/${a.reagent.id}`}>
          <span className="grow">
            <span className="strong">{a.reagent.name}</span> <span className="muted num">· lot {a.lot.lot_no}</span>
          </span>
          <ExpiryTag x={a.expiry} />
        </Link>
      ))}
      {alerts.length > 6 && (
        <div className="row">
          <Link className="hint" to="/reagents">
            {alerts.length - 6} more →
          </Link>
        </div>
      )}
    </section>
  )
}
