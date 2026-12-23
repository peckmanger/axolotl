import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ReagentModule } from '../domain/modules'
import {
  effectiveExpiry,
  expiryText,
  localToday,
  lotExpiry,
  lotRow,
  lotsOf,
  lotUseBody,
  lotUseText,
  manualLotBody,
  newReagent,
  reagentFor,
  reagentRow,
  searchReagents,
  type Reagent,
  type ReagentLot,
} from '../domain/reagents'
import { lotEntry, newEntry, type Run, type RunState } from '../domain/runs'
import { useAction } from '../lib/useAction'
import { useOpenTab } from '../shell/tabs'
import type { Row } from '../storage/kinds'
import { useOptionalCanWrite, useOptionalStorage, useOther } from '../storage/StorageProvider'
import { Suggest } from './Suggest'
import { useReagents } from './useReagents'
import { useRecipes } from '../recipes/useRecipes'
import { recipeFor } from '../domain/recipes'

// The Reagent element in three places: the builder (pick from your reagents),
// a locked protocol (what it calls for), and a run (which lot you used).

const UNITS = ['µl', 'ml', 'l', 'ng', 'µg', 'mg', 'g', 'µM', 'mM', 'M', 'U', '%', 'x']
const source = (r: Reagent) => [r.supplier, r.catalogue_no].filter(Boolean).join(' ')

// ------------------------------------------------------------------ builder

export function ReagentEditor({ m, onChange }: { m: ReagentModule; onChange: (m: ReagentModule) => void }) {
  const { reagents, lots } = useReagents()
  const recipes = useRecipes()
  const madeFrom = recipeFor({ recipeId: m.recipeId ?? null, name: m.name }, recipes)
  const storage = useOptionalStorage()
  const canWrite = useOptionalCanWrite('reagents')
  const openTab = useOpenTab()
  const { busy, error, run } = useAction()
  const set = (patch: Partial<ReagentModule>) => onChange({ ...m, ...patch })
  const fid = (k: string) => `${m.id}-${k}`
  const linked = reagentFor(m, reagents)
  const live = linked ? lotsOf(linked.id, lots).filter((l) => l.status !== 'finished') : []

  const addToShelf = () =>
    run(async () => {
      if (!storage) return
      const r = newReagent(m.name, { category: 'other' })
      await storage.save('reagents', reagentRow(r))
      set({ reagentId: r.id })
    })

  return (
    <div className="grid-reagent">
      <div className="field">
        <label htmlFor={fid('name')}>Reagent</label>
        <Suggest<Reagent>
          id={fid('name')}
          className="input sm"
          value={m.name}
          placeholder="Search your reagents, e.g. Q5 polymerase"
          options={searchReagents(m.name, reagents)}
          keyOf={(r) => r.id}
          render={(r) => ({ title: r.name, detail: source(r) || undefined, end: <small className="nowrap">{lotsOf(r.id, lots).filter((l) => l.status !== 'finished').length} lots</small> })}
          onText={(name) => set({ name, reagentId: linked && linked.name === name ? linked.id : undefined })}
          onPick={(r) => set({ name: r.name, reagentId: r.id })}
        />
      </div>
      <div className="field">
        <label htmlFor={fid('amount')}>Amount</label>
        <input id={fid('amount')} className="input sm num" value={m.amount} onChange={(e) => set({ amount: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor={fid('unit')}>Unit</label>
        <input id={fid('unit')} className="input sm" list="units" value={m.unit} onChange={(e) => set({ unit: e.target.value })} />
      </div>
      <div className="field span-all">
        <label htmlFor={fid('note')}>Note (optional)</label>
        <input id={fid('note')} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      {recipes.length > 0 && (
        <div className="field span-all">
          <label htmlFor={fid('recipe')}>Made from a recipe (optional)</label>
          <select id={fid('recipe')} className="input sm" value={m.recipeId ?? (madeFrom?.id ?? '')} onChange={(e) => set({ recipeId: e.target.value || undefined })}>
            <option value="">Not from the recipe book</option>
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <p className="hint">Prep-ahead then puts it on the week&rsquo;s make list before an experiment that uses this protocol.</p>
        </div>
      )}
      <div className="span-all linked">
        {linked ? (
          <>
            <span className="tag ok">On your shelf</span>
            <span className="muted">
              {[source(linked), live.length ? `${live.length} lot${live.length === 1 ? '' : 's'} in stock` : 'no lots in stock'].filter(Boolean).join(' · ')}
            </span>
            <button type="button" className="linkbtn" onClick={() => openTab(`/reagents/${linked.id}`, linked.name)}>
              Open
            </button>
            <span className="hint">During a run you pick which lot you used, and the lab book keeps it.</span>
          </>
        ) : m.name.trim() ? (
          <>
            <span className="tag idle">Not in your reagents</span>
            {canWrite && storage && (
              <button type="button" className="linkbtn" disabled={busy} onClick={() => void addToShelf()}>
                Add “{m.name.trim()}” to my reagents
              </button>
            )}
            <span className="hint">Linked to a reagent, the run can offer its lots. Without one, a lot number can still be typed at the bench.</span>
          </>
        ) : null}
        {error && <span className="error">{error}</span>}
      </div>
      <datalist id="units">
        {UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </div>
  )
}

// ------------------------------------------------------------------ locked protocol

export function ReagentView({ m }: { m: ReagentModule }) {
  const { reagents } = useReagents()
  const r = reagentFor(m, reagents)
  const recipes = useRecipes()
  const madeFrom = recipeFor({ recipeId: m.recipeId ?? null, name: m.name }, recipes)
  return (
    <div className="reagent-view">
      <span className="strong">{m.name || 'Reagent'}</span>
      <span className="num">{[m.amount, m.unit].filter(Boolean).join(' ')}</span>
      {r && source(r) && <span className="muted">{source(r)}</span>}
      {madeFrom && <span className="muted">from the recipe {madeFrom.name}</span>}
      {m.note && <span className="muted">{m.note}</span>}
    </div>
  )
}

// ------------------------------------------------------------------ run

/**
 * Which lot this step used. Picking one logs an append-only entry with a copy
 * of the lot's details; picking again logs another, and the latest counts.
 * An unopened lot is marked open today, and a lot past its date is allowed
 * but logged as a deviation, so the lab book says so plainly.
 */
export function RunReagent({ m, run, state, open, stepKey }: { m: ReagentModule; run: Run; state: RunState; open: boolean; stepKey: string }) {
  const { reagents, lots } = useReagents()
  const storage = useOptionalStorage()
  const other = useOther()
  const { busy, error, run: act } = useAction()
  const used = state.lots[m.id]
  const [picking, setPicking] = useState(false)
  const [typed, setTyped] = useState('')
  const reagent = reagentFor(m, reagents)
  const today = localToday()
  const choices = reagent ? lotsOf(reagent.id, lots).filter((l) => l.status !== 'finished') : []
  const save = (x: object) => storage!.save('run_entries', x as Row)

  const pick = (lot: ReagentLot) => {
    if (!storage || !reagent) return
    const e = effectiveExpiry(lot)
    if (e && e.day < today && !confirm(`Lot ${lot.lot_no} expired on ${e.day}. Record it as used anyway? The run will note it as a deviation.`)) return
    void act(async () => {
      const body = lotUseBody(reagent, lot, today)
      await save(lotEntry(run, m.id, body))
      if (body.expired) await save(newEntry(run, 'deviation', stepKey, { text: `${reagent.name}: used lot ${lot.lot_no}, past its date (${body.expires_on})` }))
      // In somebody else's run the shelf is theirs to keep.
      if (lot.status === 'in_stock' && !other) await storage.save('reagent_lots', lotRow({ ...lot, status: 'in_use', opened_on: lot.opened_on ?? today }) as Row)
      setPicking(false)
    })
  }

  const pickTyped = () => {
    if (!storage || !typed.trim()) return
    void act(async () => {
      await save(lotEntry(run, m.id, manualLotBody(m.name || 'Reagent', typed, reagent)))
      setTyped('')
      setPicking(false)
    })
  }

  return (
    <div>
      <ReagentView m={m} />
      <div className="lot-pick">
        {used ? (
          <div className="linked">
            <span className={`tag ${used.expired ? 'warn' : 'ok'}`}>Lot recorded</span>
            <span>{lotUseText(used)}</span>
            {open && !picking && (
              <button type="button" className="linkbtn" onClick={() => setPicking(true)}>
                Change
              </button>
            )}
          </div>
        ) : (
          <div className="linked">
            <span className="tag idle">Which lot?</span>
            {!open && <span className="muted">No lot was recorded.</span>}
          </div>
        )}
        {open && (!used || picking) && (
          <>
            {choices.length > 0 && (
              <div className="choices" role="group" aria-label={`Lots of ${reagent!.name}`}>
                {choices.map((l) => {
                  const x = lotExpiry(l, today, reagent!.warn_days)
                  return (
                    <button key={l.id} type="button" disabled={busy} aria-pressed={used?.lot_id === l.id} onClick={() => pick(l)}>
                      Lot {l.lot_no}
                      <small>
                        {l.status === 'in_use' ? 'open' : 'unopened'} · {expiryText(x)}
                      </small>
                    </button>
                  )
                })}
              </div>
            )}
            {reagent && choices.length === 0 && (
              <p className="hint">
                No lots of {reagent.name} in stock.{' '}
                <Link to={`/reagents/${reagent.id}`} className="linkbtn">
                  Add one
                </Link>{' '}
                or type the number from the bottle.
              </p>
            )}
            {!reagent && <p className="hint">This step is not linked to one of your reagents. Type the lot number from the bottle.</p>}
            <div className="filterbar">
              <input
                className="input sm grow"
                aria-label={`Lot number of ${m.name || 'the reagent'}`}
                placeholder={choices.length ? 'Another lot: type its number' : 'Lot number'}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && pickTyped()}
              />
              <button type="button" className="btn sm" disabled={busy || !typed.trim()} onClick={pickTyped}>
                Record lot
              </button>
              {picking && (
                <button type="button" className="linkbtn" onClick={() => setPicking(false)}>
                  Cancel
                </button>
              )}
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  )
}
