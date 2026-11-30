import { moduleInfo, type Module } from '../domain/modules'
import type { ExperimentSettings } from '../domain/projects'

// What this experiment needs before it can be run. Which settings are asked
// for depends on what the chosen protocol actually contains: a protocol with
// no equipment module has nothing to book, and asking anyway is noise.

export interface ProtocolOffers {
  days: string[]
  equipment: { name: string; leadDays: number }[]
  timers: number
  plates: number
  tables: number
  calculators: number
}

export function offersOf(modules: Module[]): ProtocolOffers {
  return {
    days: modules.filter((m) => m.type === 'day').map((m) => (m.type === 'day' ? m.label || `Day ${m.day}` : '')),
    equipment: modules.filter((m) => m.type === 'equipment').map((m) => (m.type === 'equipment' ? { name: m.name || 'Equipment', leadDays: m.leadDays } : { name: '', leadDays: 0 })),
    timers: modules.filter((m) => m.type === 'timer').length,
    plates: modules.filter((m) => m.type === 'plate').length,
    tables: modules.filter((m) => m.type === 'table').length,
    calculators: modules.filter((m) => m.type === 'calculator').length,
  }
}

/** One line per thing the protocol brings with it, so the run holds no surprises. */
export function ProtocolOffersList({ offers }: { offers: ProtocolOffers }) {
  const items: { type: Module['type']; text: string }[] = [
    ...(offers.days.length ? [{ type: 'day' as const, text: `${offers.days.length} day${offers.days.length === 1 ? '' : 's'}: ${offers.days.join(', ')}` }] : []),
    ...(offers.timers ? [{ type: 'timer' as const, text: `${offers.timers} timer${offers.timers === 1 ? '' : 's'} to start at the bench` }] : []),
    ...(offers.plates ? [{ type: 'plate' as const, text: `${offers.plates} plate layout${offers.plates === 1 ? '' : 's'}` }] : []),
    ...(offers.tables ? [{ type: 'table' as const, text: `${offers.tables} table${offers.tables === 1 ? '' : 's'} to fill in while running` }] : []),
    ...(offers.calculators ? [{ type: 'calculator' as const, text: `${offers.calculators} calculator${offers.calculators === 1 ? '' : 's'}` }] : []),
    ...offers.equipment.map((e) => ({ type: 'equipment' as const, text: `${e.name} — book ${e.leadDays} day${e.leadDays === 1 ? '' : 's'} ahead` })),
  ]
  if (!items.length) return <p className="hint">This protocol has no timers, plates or bookings, so there is nothing to set up.</p>
  return (
    <ul className="offers">
      {items.map((i, n) => (
        <li key={n}>
          <span className="kmark" style={{ background: moduleInfo(i.type).colour }} aria-hidden="true" />
          {i.text}
        </li>
      ))}
    </ul>
  )
}

export function RunSettingsFields({
  settings,
  offers,
  hasDate,
  onChange,
  idPrefix = 'rs',
}: {
  settings: ExperimentSettings
  offers: ProtocolOffers
  hasDate: boolean
  onChange: (patch: ExperimentSettings) => void
  idPrefix?: string
}) {
  const id = (s: string) => `${idPrefix}-${s}`
  const set = (patch: ExperimentSettings) => onChange({ ...settings, ...patch })
  return (
    <div className="stack" style={{ paddingTop: 14 }}>
      <ProtocolOffersList offers={offers} />
      <div className="grid2">
        <div className="field">
          <label htmlFor={id('reps')}>Replicates</label>
          <input
            id={id('reps')}
            className="input num"
            type="number"
            min={1}
            max={99}
            value={settings.replicates ?? 1}
            onChange={(e) => set({ replicates: Math.max(1, Math.min(99, Math.floor(Number(e.target.value) || 1))) })}
          />
          <p className="hint">How many times each condition is done.</p>
        </div>
        {hasDate && (
          <div className="field">
            <label htmlFor={id('remind')}>Remind me, days before</label>
            <input
              id={id('remind')}
              className="input num"
              type="number"
              min={0}
              max={60}
              value={settings.remindDaysBefore ?? 0}
              onChange={(e) => set({ remindDaysBefore: Math.max(0, Math.min(60, Math.floor(Number(e.target.value) || 0))) })}
            />
            <p className="hint">0 for no reminder. A to-do is made when the days are put on the calendar.</p>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor={id('samples')}>Samples</label>
        <textarea
          id={id('samples')}
          className="input"
          rows={4}
          placeholder={'3D7 wild type\nKO line 1\nKO line 2'}
          value={(settings.samples ?? []).join('\n')}
          onChange={(e) => set({ samples: e.target.value.split('\n') })}
        />
        <p className="hint">One per line. They go into the export, and into the tables you fill in during the run.</p>
      </div>
      {offers.equipment.length > 0 && (
        <div className="field">
          <label className="checkline">
            <input type="checkbox" checked={settings.bookEquipment ?? true} onChange={(e) => set({ bookEquipment: e.target.checked })} /> Put the bookings on the calendar
          </label>
          <p className="hint">{offers.equipment.map((e) => `${e.name} (${e.leadDays} d ahead)`).join(', ')}.</p>
        </div>
      )}
      <div className="field">
        <label htmlFor={id('setup')}>Anything else about the setup</label>
        <textarea id={id('setup')} className="input" rows={3} value={settings.setupNotes ?? ''} onChange={(e) => set({ setupNotes: e.target.value })} />
      </div>
    </div>
  )
}
