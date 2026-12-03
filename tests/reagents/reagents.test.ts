import { calcDef } from '../../src/calc'
import { defaults } from '../../src/calc/types'
import { CHEMICALS, searchMw } from '../../src/domain/chemicals'
import { newModule, type ReagentModule } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import {
  effectiveExpiry,
  expiryAlerts,
  expiryText,
  lotExpiry,
  lotRow,
  lotsOf,
  lotUseBody,
  manualLotBody,
  newLot,
  newReagent,
  reagentFor,
  reagentRow,
  searchReagents,
  toLot,
  toLotUse,
  toReagent,
} from '../../src/domain/reagents'
import { lotEntry, newEntry, newRun, replay, toEntry } from '../../src/domain/runs'
import { runDoc } from '../../src/export/document'
import { toMarkdown } from '../../src/export/render'

const TODAY = '2026-12-02'
const nacl = newReagent('Sodium chloride', { supplier: 'Sigma', catalogue_no: 'S7653', mw: 58.44, formula: 'NaCl' })
const q5 = newReagent('Q5 polymerase', { category: 'enzyme', supplier: 'NEB', catalogue_no: 'M0491', warn_days: 14 })

describe('a lot expires', () => {
  it('on its label date, or opened + "use within" days, whichever is first', () => {
    const lot = newLot(nacl, TODAY, { lot_no: 'A1', expires_on: '2027-06-01' })
    expect(effectiveExpiry(lot)).toEqual({ day: '2027-06-01', why: 'printed' })
    expect(effectiveExpiry({ ...lot, opened_on: '2026-12-01', use_within_days: 30 })).toEqual({ day: '2026-12-31', why: 'opened' })
    // Opening late enough that the label date comes first.
    expect(effectiveExpiry({ ...lot, opened_on: '2027-05-20', use_within_days: 30 })).toEqual({ day: '2027-06-01', why: 'printed' })
    expect(effectiveExpiry({ ...lot, expires_on: null })).toBeNull()
  })

  it('warns within the reagent’s warning time and says so in words', () => {
    const lot = newLot(q5, TODAY, { lot_no: 'B', expires_on: '2026-12-12' })
    expect(lotExpiry(lot, TODAY, 14)).toMatchObject({ level: 'soon', daysLeft: 10 })
    expect(lotExpiry(lot, TODAY, 5)).toMatchObject({ level: 'ok' })
    expect(lotExpiry({ ...lot, expires_on: '2026-11-30' }, TODAY)).toMatchObject({ level: 'expired', daysLeft: -2 })
    expect(lotExpiry({ ...lot, status: 'finished' }, TODAY).level).toBe('finished')
    expect(lotExpiry({ ...lot, expires_on: null }, TODAY).level).toBe('unknown')
    expect(expiryText(lotExpiry(lot, TODAY, 14))).toBe('expires in 10 days')
    expect(expiryText(lotExpiry({ ...lot, expires_on: TODAY }, TODAY))).toBe('expires today')
    expect(expiryText(lotExpiry({ ...lot, expires_on: '2026-12-01' }, TODAY))).toBe('expired yesterday')
    expect(expiryText(lotExpiry({ ...lot, expires_on: null, opened_on: '2026-11-01', use_within_days: 7 }, TODAY))).toBe('expired 24 days ago (opened)')
  })

  it('lists expired and expiring lots worst first, and never a used-up one', () => {
    const lots = [
      newLot(nacl, TODAY, { lot_no: 'fine', expires_on: '2028-01-01' }),
      newLot(q5, TODAY, { lot_no: 'soon', expires_on: '2026-12-10' }),
      newLot(nacl, TODAY, { lot_no: 'gone', expires_on: '2026-11-01' }),
      newLot(nacl, TODAY, { lot_no: 'empty', expires_on: '2026-10-01', status: 'finished' }),
      newLot(nacl, TODAY, { lot_no: 'retired', expires_on: '2026-10-01', deleted_at: '2026-11-01T00:00:00Z' }),
    ]
    expect(expiryAlerts([nacl, q5], lots, TODAY).map((a) => a.lot.lot_no)).toEqual(['gone', 'soon'])
  })

  it('orders a reagent’s lots as you would reach for them', () => {
    const lots = [
      newLot(nacl, TODAY, { lot_no: 'late', expires_on: '2028-01-01' }),
      newLot(nacl, TODAY, { lot_no: 'used', status: 'finished' }),
      newLot(nacl, TODAY, { lot_no: 'early', expires_on: '2027-01-01' }),
      newLot(nacl, TODAY, { lot_no: 'open', status: 'in_use', expires_on: '2029-01-01' }),
      newLot(q5, TODAY, { lot_no: 'other' }),
    ]
    expect(lotsOf(nacl.id, lots).map((l) => l.lot_no)).toEqual(['open', 'early', 'late', 'used'])
  })
})

describe('rows', () => {
  it('survive a round trip and clean what the server would refuse', () => {
    expect(toReagent(reagentRow(nacl))).toEqual({ ...nacl, deleted_at: null })
    expect(reagentRow({ ...nacl, mw: 0 }).mw).toBeNull()
    expect(toReagent({ id: 'x', name: 'Odd', category: 'potion', warn_days: 9000 })).toMatchObject({ category: 'other', warn_days: 365 })
    const lot = newLot(nacl, TODAY, { lot_no: 'A1', use_within_days: 0 })
    expect(lotRow(lot).use_within_days).toBeNull()
    expect(toLot(lotRow(lot))).toMatchObject({ lot_no: 'A1', reagent_id: nacl.id, status: 'in_stock', received_on: TODAY })
  })
})

describe('finding a reagent', () => {
  it('a step means the reagent it is linked to, else the one with its exact name', () => {
    const step = { ...(newModule('reagent') as ReagentModule), name: 'q5 polymerase' }
    expect(reagentFor(step, [nacl, q5])?.id).toBe(q5.id)
    expect(reagentFor({ ...step, name: 'Taq' }, [nacl, q5])).toBeUndefined()
    expect(reagentFor({ ...step, name: 'Taq', reagentId: nacl.id }, [nacl, q5])?.id).toBe(nacl.id)
    // A link to a removed reagent falls back to the name.
    expect(reagentFor({ ...step, reagentId: 'gone' }, [nacl, q5])?.id).toBe(q5.id)
  })

  it('search matches name start first, then words, then supplier and catalogue number', () => {
    const tris = newReagent('Tris base')
    const hcl = newReagent('Tris-HCl')
    expect(searchReagents('tris', [hcl, nacl, tris]).map((r) => r.name)).toEqual(['Tris base', 'Tris-HCl'])
    expect(searchReagents('M0491', [nacl, q5]).map((r) => r.name)).toEqual(['Q5 polymerase'])
    expect(searchReagents('chloride', [nacl, q5]).map((r) => r.name)).toEqual(['Sodium chloride'])
  })
})

describe('the chemical library', () => {
  it('has a sensible molar mass for every entry and no duplicates', () => {
    for (const c of CHEMICALS) expect(c.mw).toBeGreaterThan(1)
    expect(new Set(CHEMICALS.map((c) => c.name.toLowerCase())).size).toBe(CHEMICALS.length)
    expect(CHEMICALS.find((c) => c.name === 'Tris base')?.mw).toBe(121.14)
  })

  it('finds by name, formula or abbreviation', () => {
    expect(searchMw('NaCl')[0]).toMatchObject({ name: 'Sodium chloride', mw: 58.44 })
    expect(searchMw('edta').map((h) => h.name)).toContain('EDTA disodium dihydrate')
    expect(searchMw('bme')[0].name).toBe('β-Mercaptoethanol')
    expect(searchMw('BSA')[0]).toMatchObject({ approx: true })
    expect(searchMw('')).toEqual([])
  })

  it('puts your own reagent first and hides the built-in one of the same name', () => {
    const mine = newReagent('Sodium chloride', { mw: 58.443 })
    const hits = searchMw('sodium chloride', [mine])
    expect(hits[0]).toMatchObject({ mw: 58.443, source: { kind: 'shelf', reagentId: mine.id } })
    expect(hits.filter((h) => h.name === 'Sodium chloride')).toHaveLength(1)
    // A reagent without a molar mass has nothing to offer the calculator.
    expect(searchMw('q5', [q5])).toEqual([])
  })

  it('names the compound in the molarity answer', () => {
    const def = calcDef('molarity')!
    const r = def.compute({ ...defaults(def), compound: 'Sodium chloride', mw: '58.44', conc: '1', volume: '100' })
    expect(r.summary).toBe('Weigh 5.84 g Sodium chloride, make up to 100 mL')
  })
})

describe('a run records the lot', () => {
  const version = () => {
    const v = { ...newProtocol('Lysis', null), locked: true }
    v.modules = [{ ...(newModule('reagent') as ReagentModule), name: 'Sodium chloride', amount: '5', unit: 'ml', reagentId: nacl.id }]
    return v
  }

  it('as an entry with a copy of the lot, and the lot id in its own column', () => {
    const v = version()
    const run = newRun(v, null)
    const lot = newLot(nacl, TODAY, { lot_no: 'SLBX123', expires_on: '2027-03-01', status: 'in_use', opened_on: '2026-11-20' })
    const e = lotEntry(run, v.modules[0].id, lotUseBody(nacl, lot, TODAY))
    expect(e).toMatchObject({ kind: 'value', step_id: v.modules[0].id, lot_id: lot.id })
    expect(e.body).toMatchObject({ kind: 'lot', lot_no: 'SLBX123', supplier: 'Sigma', catalogue_no: 'S7653', expires_on: '2027-03-01', expired: false })
    expect(toEntry(JSON.parse(JSON.stringify(e)))).toEqual(e)
    // A lot typed at the bench has no id, so the column is left off.
    const typed = lotEntry(run, v.modules[0].id, manualLotBody('Sodium chloride', ' X9 '))
    expect('lot_id' in typed).toBe(false)
    expect(typed.body).toMatchObject({ lot_no: 'X9', manual: true })
  })

  it('the latest pick counts, and the lab book export lists it', () => {
    const v = version()
    const run = newRun(v, null)
    const m = v.modules[0].id
    const old = newLot(nacl, TODAY, { lot_no: 'OLD', expires_on: '2026-11-01' })
    const fresh = newLot(nacl, TODAY, { lot_no: 'NEW', expires_on: '2027-11-01' })
    const entries = [
      lotEntry(run, m, lotUseBody(nacl, old, TODAY), new Date('2026-12-02T09:00:00Z')),
      lotEntry(run, m, lotUseBody(nacl, fresh, TODAY), new Date('2026-12-02T09:01:00Z')),
      newEntry(run, 'note', null, { text: 'unrelated' }, new Date('2026-12-02T09:02:00Z')),
    ]
    expect(entries[0].body.expired).toBe(true)
    const state = replay(entries)
    expect(state.lots[m]).toMatchObject({ lot_no: 'NEW', reagent: 'Sodium chloride' })
    const md = toMarkdown(runDoc(run, entries))
    expect(md).toContain('Lot NEW (Sigma, S7653) · expires 2027-11-01')
    expect(md).toContain('Reagent lots used')
    expect(md).not.toContain('Lot OLD')
  })

  it('reads back only real lot entries', () => {
    expect(toLotUse({ kind: 'calc' })).toBeNull()
    expect(toLotUse({ kind: 'lot' })).toBeNull()
  })
})
