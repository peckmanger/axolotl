import { DEFAULT_TODO_RULES, saveTodoRules, useTodoRules } from '../domain/todoRules'

// Settings → To-dos (V2.10.0): the two things the app does by itself with a
// to-do, and the switch for each.

const KEEP = [
  { hours: 0, label: 'Straight away' },
  { hours: 24, label: 'For a day' },
  { hours: 24 * 7, label: 'For a week' },
]

const WEEKEND = [
  { id: 'ask', label: 'Ask me' },
  { id: 'move', label: 'Move it' },
  { id: 'keep', label: 'Leave it' },
] as const

export function TodoSettings() {
  const rules = useTodoRules()
  return (
    <section className="section" aria-labelledby="s-todos">
      <h2 className="h2" id="s-todos">
        To-dos
      </h2>

      <p className="hint">A to-do you tick off stays in the list with a line through it, so you can see what you have done and untick a mistake.</p>
      <div className="seg todo-seg" role="radiogroup" aria-label="A ticked-off to-do goes">
        {KEEP.map((k) => (
          <button key={k.hours} type="button" role="radio" aria-checked={rules.keepDoneHours === k.hours} onClick={() => saveTodoRules({ ...rules, keepDoneHours: k.hours })}>
            {k.label}
          </button>
        ))}
      </div>

      <p className="hint" style={{ marginTop: 18 }}>
        Booking kit a few days ahead can land on a Saturday. The working day before is usually what you meant; your working days are set under Working hours.
      </p>
      <div className="seg todo-seg" role="radiogroup" aria-label="A booking that falls on a day off">
        {WEEKEND.map((w) => (
          <button key={w.id} type="button" role="radio" aria-checked={rules.weekendBooking === w.id} onClick={() => saveTodoRules({ ...rules, weekendBooking: w.id })}>
            {w.label}
          </button>
        ))}
      </div>

      {(rules.keepDoneHours !== DEFAULT_TODO_RULES.keepDoneHours || rules.weekendBooking !== DEFAULT_TODO_RULES.weekendBooking) && (
        <div className="actions">
          <button className="btn" onClick={() => saveTodoRules({ ...DEFAULT_TODO_RULES })}>
            Back to the standard rules
          </button>
        </div>
      )}

      <p className="hint">Kept on this device. Dragging a to-do onto another day moves it, on the computer and the phone alike.</p>
    </section>
  )
}
