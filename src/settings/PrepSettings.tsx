import { PREP_SETTINGS_DEFAULTS, resetPrepSettings, setPrepSettings, usePrepSettings } from '../lib/prepStore'

// Settings → Prep-ahead (V2.27.0). Every automatic behaviour ships with the
// setting that governs it, so the lead times the pane works from are here,
// with the rule each one feeds written beside it.

export function PrepSettings() {
  const s = usePrepSettings()
  const number = (key: 'makeLeadDays' | 'orderLeadDays' | 'bookLeadDays' | 'horizonDays', label: string, hint: string, max: number) => (
    <div className="field">
      <label htmlFor={`prep-${key}`}>{label}</label>
      <div className="with-unit">
        <input
          id={`prep-${key}`}
          className="input sm num"
          type="number"
          min={0}
          max={max}
          value={s[key]}
          onChange={(e) => setPrepSettings({ [key]: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
        />
        <span className="unit-label keepcase">days</span>
      </div>
      <p className="hint">{hint}</p>
    </div>
  )
  return (
    <section className="section" aria-labelledby="s-prep">
      <h2 className="h2" id="s-prep">
        Prep-ahead
      </h2>
      <p className="hint">
        In the week views, a pane lists what has to be made, ordered or booked before the days you have planned. It reads the experiments planned in those
        days, the protocols they run, the recipe book, the lots on your shelf and the equipment steps.
      </p>
      <label className="checkline">
        <input type="checkbox" checked={s.show} onChange={(e) => setPrepSettings({ show: e.target.checked })} />
        <span>Show the pane in This week and Next week</span>
      </label>
      <div className="grid-two" style={{ marginTop: 14 }}>
        {number('makeLeadDays', 'Make something', 'How long before it is used a recipe should be made. A recipe that keeps fewer days than this is made that much later instead, so a two-day buffer is never made five days early.', 60)}
        {number('orderLeadDays', 'Order something', 'How long your supplier takes. A reagent counts as needing ordering when no lot is in stock, or every lot has expired by the day it is needed.', 180)}
      </div>
      <div className="grid-two">
        {number('bookLeadDays', 'Book equipment', 'Used when an equipment step does not carry its own lead time; the step wins when it does.', 180)}
        {number('horizonDays', 'Look ahead', 'How far ahead the pane looks when it is asked for a stretch of days rather than one week.', 90)}
      </div>
      <label className="checkline">
        <input type="checkbox" checked={s.workDaysOnly} onChange={(e) => setPrepSettings({ workDaysOnly: e.target.checked })} />
        <span>Count working days only</span>
      </label>
      <p className="hint">
        With this on, stepping back three days from a Monday lands on the Wednesday before, using the days you set under Working hours. With it off, every day
        counts, weekend included.
      </p>
      <div className="actions">
        <button className="btn" type="button" onClick={resetPrepSettings} disabled={JSON.stringify(s) === JSON.stringify(PREP_SETTINGS_DEFAULTS)}>
          Reset to defaults
        </button>
      </div>
    </section>
  )
}
