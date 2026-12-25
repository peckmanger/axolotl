import { useEffect, useState } from 'react'
import { MARKING_SCHEMES } from '../domain/mice'
import { saveMouseRules, useMouseRules } from '../lib/mouseStore'
import { useAction } from '../lib/useAction'
import { useCanWrite, useStorage } from '../storage/StorageProvider'

// Settings → Mouse House (V2.M1.0). Every automatic behaviour ships with the
// setting that governs it, so the limit the cages warn about, and the
// warnings themselves, are here.

export function MouseSettings() {
  const rules = useMouseRules()
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('user_settings')
  const { error, run } = useAction()
  const set = (patch: Parameters<typeof saveMouseRules>[1]) => void run(() => saveMouseRules(storage, patch))
  // Typed into its own state and saved as it goes, so a keystroke is never
  // lost while the save before it is in flight.
  const [limit, setLimit] = useState(String(rules.cageLimit))
  useEffect(() => setLimit(String(rules.cageLimit)), [rules.cageLimit])

  return (
    <section className="section" aria-labelledby="s-mice">
      <h2 className="h2" id="s-mice">
        Mouse House
      </h2>
      <p className="hint">
        The cages, the mice in them and what has happened to each. These settings decide what the app warns you about; it never stops you doing something, it
        only asks first.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!canWrite && <p className="hint">{reason}</p>}
      <div className="grid-two">
        <div className="field">
          <label htmlFor="mice-limit">Mice per cage</label>
          <input
            id="mice-limit"
            className="input sm num"
            type="number"
            min={1}
            max={20}
            value={limit}
            disabled={!canWrite}
            onChange={(e) => {
              setLimit(e.target.value)
              if (e.target.value.trim()) set({ cageLimit: Math.max(1, Math.round(Number(e.target.value) || 1)) })
            }}
          />
          <p className="hint">How many a cage normally holds. Putting one more in asks first; it is never refused.</p>
        </div>
        <div className="field">
          <label htmlFor="mice-scheme">Marking scheme</label>
          <select id="mice-scheme" className="input sm" value={rules.scheme} disabled={!canWrite} onChange={(e) => set({ scheme: e.target.value as 'tail' })}>
            {MARKING_SCHEMES.filter((s) => s.offered).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <p className="hint">How a mouse is told apart from its cage mates. Tail stripes are the only scheme Axolotl draws; another can be added when you have your facility's chart.</p>
        </div>
      </div>
      <label className="checkline">
        <input type="checkbox" checked={rules.warnFull} disabled={!canWrite} onChange={(e) => set({ warnFull: e.target.checked })} />
        <span>Ask before a cage goes over the limit</span>
      </label>
      <label className="checkline">
        <input type="checkbox" checked={rules.warnAlone} disabled={!canWrite} onChange={(e) => set({ warnAlone: e.target.checked })} />
        <span>Mark a cage that holds only one mouse</span>
      </label>
      <p className="hint">A cage with one mouse in it gets a red mark on the shelf, and the mouse is listed as needing you.</p>
    </section>
  )
}
