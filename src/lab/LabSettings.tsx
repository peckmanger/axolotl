import { useEffect, useState, type FormEvent } from 'react'
import { useMyAvatar } from '../account/Avatar'
import { SHARE_KINDS, type ShareKind } from '../domain/labLibrary'
import { useAction } from '../lib/useAction'
import type { LabState } from '../storage/sync/remote'
import { useStorage } from '../storage/StorageProvider'
import { PersonLine } from './PersonLine'
import { useLabState } from './useLab'

// Settings → You and your lab (V2.32.0): your name as others see it, who is
// in your lab, and what you put in its library without being asked each time.

export function LabSettings() {
  const { storage } = useStorage()
  const state = useLabState()
  const { busy, error, run } = useAction()
  const [name, setName] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)

  // Ask again on opening, so a change an admin just made is here.
  useEffect(() => void storage.lab?.refresh().catch(() => undefined), [storage])

  if (state === undefined) return null
  if (state === null)
    return (
      <section className="section" aria-labelledby="s-lab">
        <h2 className="h2" id="s-lab">
          You and your lab
        </h2>
        <p className="hint">{storage.lab ? 'Labs show here once this device has reached a server that has them (SETUP.md, Part 28).' : 'The demo has one person in it, so there is no lab to share with.'}</p>
      </section>
    )

  const act = (fn: () => Promise<unknown>, done?: string) =>
    run(async () => {
      setSaid(null)
      await fn()
      await storage.lab!.refresh()
      if (done) setSaid(done)
    })
  const saveName = (e: FormEvent) => {
    e.preventDefault()
    void act(() => storage.lab!.remote.saveProfile(state.me, { display_name: name?.trim() || null }), 'Your name is saved.').then(() => setName(null))
  }
  const toggle = (kind: ShareKind, on: boolean) =>
    act(() => storage.lab!.remote.call('set_lab_auto', { p_kinds: on ? [...state.auto, kind] : state.auto.filter((k) => k !== kind) }))
  const shareAll = (kind: ShareKind, label: string) => {
    if (!confirm(`Put all your ${label.toLowerCase()} in the ${state.lab!.name} library now? Everyone in the lab will see them. You can take single ones out again on their page.`)) return
    void run(async () => {
      setSaid(null)
      await storage.syncNow()
      const n = await storage.lab!.share(kind, [], true)
      await storage.syncNow()
      setSaid(n ? `${label}: done.` : `${label}: everything you have was already there.`)
    })
  }
  const mates = state.people.filter((p) => p.lab && p.lab === state.lab?.id)

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {said && (
        <p className="notice" role="status">
          {said}
        </p>
      )}
      <section className="section" aria-labelledby="s-name">
        <h2 className="h2" id="s-name">
          Your name
        </h2>
        <p className="hint">What others in Axolotl see beside your picture. They never see your email address; only an admin does.</p>
        <form className="actions" onSubmit={saveName}>
          <input className="input" aria-label="Your name" maxLength={80} autoComplete="name" value={name ?? state.name ?? ''} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={busy || name === null || name.trim() === (state.name ?? '')}>
            Save
          </button>
        </form>
      </section>

      <section className="section" aria-labelledby="s-lab">
        <h2 className="h2" id="s-lab">
          {state.lab ? state.lab.name : 'Your lab'}
        </h2>
        {!state.lab ? (
          <p className="hint">You are not in a lab yet, so everything you have is yours alone. {state.admin ? 'Make one and put yourself in it under Settings → Admin.' : 'An admin can put you in one.'}</p>
        ) : (
          <>
            <p className="hint">
              {state.lab.edit_rule === 'everyone' ? 'Everyone in the lab may edit what is in its library.' : 'Only whoever added an item, or an admin, edits it.'} Only whoever added it, or an admin, can remove it.
            </p>
            {mates.map((p) => (
              <div className="row" key={p.id}>
                <PersonLine id={p.id} name={p.name} avatar={p.avatar} under={p.id === state.me ? 'you' : undefined} />
              </div>
            ))}
          </>
        )}
        <LabWish state={state} busy={busy} onWish={(lab) => void act(() => storage.lab!.remote.saveProfile(state.me, { wants_lab: lab }), lab ? 'An admin can see your request now.' : 'Your request is withdrawn.')} />
      </section>

      {state.lab && (
        <section className="section" aria-labelledby="s-auto">
          <h2 className="h2" id="s-auto">
            Share with the lab by itself
          </h2>
          <p className="hint">
            Tick a kind and whatever you add from now on goes into the lab library as you make it. What you already have stays as it is, unless you put it in with the button. Projects,
            experiments, runs, notes, samples and papers are never in the library.
          </p>
          {SHARE_KINDS.map((k) => (
            <div className="row" key={k.kind}>
              <label className="check grow">
                <input type="checkbox" checked={state.auto.includes(k.kind)} disabled={busy} onChange={(e) => void toggle(k.kind, e.target.checked)} />
                {k.label}
              </label>
              <button type="button" className="linkbtn" disabled={busy} aria-label={`Put in all my ${k.label.toLowerCase()} now`} onClick={() => shareAll(k.kind, k.label)}>
                Put in all I have now
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  )
}

/** Asking to join a lab. An admin says yes by moving you there. */
function LabWish({ state, busy, onWish }: { state: LabState; busy: boolean; onWish: (lab: string | null) => void }) {
  const [pick, setPick] = useState('')
  const others = state.labs.filter((l) => l.id !== state.lab?.id)
  const wanted = others.find((l) => l.id === state.wants)
  if (wanted)
    return (
      <div className="row">
        <span className="grow">You asked to join {wanted.name}. An admin decides.</span>
        <button type="button" className="linkbtn" disabled={busy} onClick={() => onWish(null)}>
          Withdraw
        </button>
      </div>
    )
  if (!others.length || state.admin) return null
  return (
    <div className="actions">
      <select className="input" aria-label="Lab to join" value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose a lab</option>
        {others.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      <button type="button" className="btn" disabled={busy || !pick} onClick={() => onWish(pick)}>
        Ask to join
      </button>
    </div>
  )
}

/** Keeps the picture others see the same as the one on your account. */
export function LabProfileSync() {
  const { storage } = useStorage()
  const state = useLabState()
  const mine = useMyAvatar()
  const animal = mine?.animal
  const colour = mine?.colour
  const theirs = state?.people.find((p) => p.id === state.me)?.avatar
  const me = state?.me
  const same = theirs?.animal === animal && theirs?.colour === colour
  useEffect(() => {
    if (!me || same || !animal || !colour || storage.readOnly) return
    void storage.lab?.remote.saveProfile(me, { avatar: { animal, colour } }).catch(() => undefined)
  }, [storage, me, same, animal, colour])
  return null
}
