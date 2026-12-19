import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../auth/authFlow'
import { DemoInbox } from '../auth/AuthScreens'

// Settings → Security: change the password, confirmed with a code emailed to
// the account's address (V2.6.0).

export function PasswordChange({ email }: { email: string }) {
  const { flow } = useAuth()
  const [step, setStep] = useState<'idle' | 'code' | 'done'>('idle')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const weak = password ? passwordProblem(password) : null
  const mismatch = again && again !== password ? 'The two passwords are not the same.' : null

  const go = (fn: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="section" aria-labelledby="s-password">
      <h2 className="h2" id="s-password">
        Password
      </h2>
      {step === 'done' && <p className="notice" role="status">Password changed. Use the new one next time you sign in.</p>}
      {step !== 'code' ? (
        <>
          <p className="hint">To change it, we email a 6-digit code to {email || 'your address'} first, so only you can.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={() => void go(async () => (await flow.requestPasswordChangeCode(), setStep('code')))()}>
              {busy ? 'Sending…' : 'Change password'}
            </button>
          </div>
        </>
      ) : (
        <form className="stack-s password-form" onSubmit={go(async () => (await flow.changePassword(code, password), setStep('done'), setCode(''), setPassword(''), setAgain('')))} noValidate>
          <p className="hint">The code is on its way to {email}. It works once, for an hour.</p>
          <DemoInbox />
          <div className="field">
            <label htmlFor="pw-code">Code from the email</label>
            <input id="pw-code" className="input sm mono" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pw-new">New password</label>
            <input id="pw-new" className="input sm" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="hint">{weak ?? `At least ${MIN_PASSWORD_LENGTH} characters, with letters and a number.`}</p>
          </div>
          <div className="field">
            <label htmlFor="pw-again">New password again</label>
            <input id="pw-again" className="input sm" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            {mismatch && <p className="hint">{mismatch}</p>}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button className="btn primary" disabled={busy || !code || !password || again !== password || Boolean(weak)}>
              {busy ? 'Saving…' : 'Set new password'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void go(() => flow.requestPasswordChangeCode())()}>
              Send a new code
            </button>
            <button type="button" className="linkbtn" onClick={() => (setStep('idle'), setError(null))}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
