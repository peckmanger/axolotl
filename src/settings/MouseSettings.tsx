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
  const [endpoint, setEndpoint] = useState(String(rules.endpointPercent))
  useEffect(() => setEndpoint(String(rules.endpointPercent)), [rules.endpointPercent])
  const [bleed, setBleed] = useState(String(rules.bleedEveryDays))
  useEffect(() => setBleed(String(rules.bleedEveryDays)), [rules.bleedEveryDays])
  const [weeks, setWeeks] = useState(String(rules.reuseWeeks))
  useEffect(() => setWeeks(String(rules.reuseWeeks)), [rules.reuseWeeks])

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
      <h3 className="h3" style={{ marginTop: 18 }}>
        On a study
      </h3>
      <p className="hint">
        What follows applies to a mouse that is being watched: one linked to an experiment, or one with an infection day. A single mouse can differ from these
        numbers; its own page says so.
      </p>
      <div className="grid-two">
        <div className="field">
          <label htmlFor="mice-endpoint">Endpoint parasitaemia (%)</label>
          <input
            id="mice-endpoint"
            className="input sm num"
            type="number"
            min={0.01}
            max={100}
            step="any"
            value={endpoint}
            disabled={!canWrite}
            onChange={(e) => {
              setEndpoint(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() && n > 0 && n <= 100) set({ endpointPercent: n })
            }}
          />
          <p className="hint">The count above which a mouse should come off the study soon. You set it; Axolotl has no figure of its own, because it depends on your licence and your parasite.</p>
        </div>
        <div className="field">
          <label htmlFor="mice-bleed">Tail bleeds every (days)</label>
          <input
            id="mice-bleed"
            className="input sm num"
            type="number"
            min={1}
            max={365}
            value={bleed}
            disabled={!canWrite}
            onChange={(e) => {
              setBleed(e.target.value)
              if (e.target.value.trim()) set({ bleedEveryDays: Math.max(1, Math.round(Number(e.target.value) || 1)) })
            }}
          />
          <p className="hint">Counted from the last bleed, or from the day it was infected. While its experiment is running the next one goes on the calendar.</p>
        </div>
        <div className="field">
          <label htmlFor="mice-reuse">Reusable after (weeks)</label>
          <input
            id="mice-reuse"
            className="input sm num"
            type="number"
            min={1}
            max={52}
            value={weeks}
            disabled={!canWrite}
            onChange={(e) => {
              setWeeks(e.target.value)
              if (e.target.value.trim()) set({ reuseWeeks: Math.max(1, Math.round(Number(e.target.value) || 1)) })
            }}
          />
          <p className="hint">A mouse given a transfected line that has never been positive can be used again after this long.</p>
        </div>
      </div>
      <label className="checkline">
        <input type="checkbox" checked={rules.warnEndpoint} disabled={!canWrite} onChange={(e) => set({ warnEndpoint: e.target.checked })} />
        <span>Warn when a mouse is at or above its endpoint</span>
      </label>
      <p className="hint">The warning appears in the Notification Center and on the mouse's page. A tail bleed that is overdue is listed there as well.</p>
    </section>
  )
}
