import { openingView, PLAN_VIEWS, setPlanSettings, usePlanSettings, viewInfo } from '../domain/planView'

// Settings → Plan overview: which view the first tab opens on (and so what it
// is called), and whether "This week" moves on to next week from Thursday.

export function PlanSettings() {
  const s = usePlanSettings()
  const opens = viewInfo(openingView(s))
  return (
    <section className="section" aria-labelledby="s-plan">
      <h2 className="h2" id="s-plan">
        Plan overview
      </h2>
      <p className="hint">The first place in the sidebar opens on this view and takes its name. Today it opens on {opens.label}.</p>
      <div className="seg plan-seg" role="radiogroup" aria-label="Opens on">
        {PLAN_VIEWS.map((v) => (
          <button key={v.id} type="button" role="radio" aria-checked={s.start === v.id} onClick={() => setPlanSettings({ start: v.id })}>
            {v.label}
          </button>
        ))}
      </div>
      <label className="checkline" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={s.rollover} onChange={(e) => setPlanSettings({ rollover: e.target.checked })} />
        <span>From Thursday, This week opens on next week</span>
      </label>
      <p className="hint">Late in the week, the days left are mostly planned already, and next week is what you are planning. Only applies when the view is This week.</p>
    </section>
  )
}
