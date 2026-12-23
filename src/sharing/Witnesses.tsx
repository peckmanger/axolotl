import { useState } from 'react'
import { showCode, type Experiment } from '../domain/projects'
import { useAction } from '../lib/useAction'
import { useOther, useStorage } from '../storage/StorageProvider'
import { usePeople, useTogether } from './useShares'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Under the signature: who signed as a witness, whom you asked, and asking somebody. */
export function Witnesses({ x }: { x: Experiment }) {
  const { storage } = useStorage()
  const other = useOther()
  const state = useTogether()
  const { others, person } = usePeople()
  const { busy, error, setError, run } = useAction()
  const [to, setTo] = useState('')
  const signed = x.witnesses ?? []
  const asked = other ? [] : (state?.asked_by_me ?? []).filter((w) => w.experiment === x.id)
  // One witness is what a record needs, so nobody else is asked while one is.
  const free = signed.length || asked.some((w) => w.state === 'asked') ? [] : others.filter((p) => !asked.some((w) => w.person === p.id))
  const ask = () =>
    run(async () => {
      // The witness reads the signed record on the server, so it has to be there.
      const done = await storage.syncNow()
      if (done.offline) return setError('This needs a connection. Try again when you are online.')
      await storage.shares!.askWitness(x.id, to, `${showCode(x.code)} ${x.name}`)
      setTo('')
    })
  return (
    <div className="witnesses">
      {signed.map((w) => (
        <p key={w.id} className="notice">
          Witnessed by <strong>{w.name}</strong> on {when(w.at)}.
        </p>
      ))}
      {asked.map((w) => (
        <p key={w.id} className="hint">
          {person(w.person).name} {w.state === 'asked' ? 'has been asked to sign as a witness and has not answered yet.' : 'declined to sign as a witness.'}{' '}
          <button type="button" className="linkbtn" disabled={busy} onClick={() => void run(() => storage.shares!.withdrawWitness(w.id))}>
            {w.state === 'asked' ? 'Take it back' : 'Clear'}
          </button>
        </p>
      ))}
      {state && !other && free.length > 0 && (
        <div className="actions">
          <select className="input sm" aria-label="Witness" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Choose a witness</option>
            {free.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn" disabled={busy || !to} onClick={() => void ask()}>
            Ask to witness
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
