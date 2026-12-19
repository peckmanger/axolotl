import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { useStorage } from '../storage/StorageProvider'
import { AvatarPicker } from '../account/Avatar'
import { PasswordChange } from '../account/PasswordChange'

/** The account, two-factor, recovery codes, and signing out. */
export function SecuritySettings() {
  const { storage } = useStorage()
  const { flow, backend, state, refresh, setRecoveryCodes, hold } = useAuth()
  const [remaining, setRemaining] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = (fn: () => Promise<unknown>) => async () => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    backend.remainingRecoveryCodes().then(setRemaining, () => setRemaining(null))
  }, [backend])
  const email = state && 'session' in state ? state.session.email : ''

  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <section className="section" aria-labelledby="s-avatar">
        <h2 className="h2" id="s-avatar">
          Profile picture
        </h2>
        <p className="hint">An animal and a colour, chosen separately. It shows in the sidebar, and to others once labs share Axolotl.</p>
        <AvatarPicker />
      </section>
      <PasswordChange email={email} />
      <section className="section" aria-labelledby="s-security">
        <h2 className="h2" id="s-security">
          Security
        </h2>
        <dl className="kv">
          <dt>Account</dt>
          <dd>{email}</dd>
          <dt>Two-factor</dt>
          <dd>
            <span className="tag ok">On</span> authenticator app
          </dd>
          <dt>Version</dt>
          <dd className="mono">
            {import.meta.env.VITE_BUILD ?? 'dev'} · {location.host}
          </dd>
          <dt>Recovery codes</dt>
          <dd className="num">{remaining === null ? '—' : `${remaining} left`}</dd>
        </dl>
        <div className="actions">
          <button className="btn" disabled={busy} onClick={act(async () => setRecoveryCodes(await hold(() => flow.regenerateRecoveryCodes())))}>
            New recovery codes
          </button>
          <button
            className="btn dark"
            disabled={busy}
            onClick={act(async () => {
              await storage.cache.clearAll(['folder'])
              await flow.signOut()
              await refresh()
            })}
          >
            Sign out
          </button>
        </div>
      </section>
    </>
  )
}
