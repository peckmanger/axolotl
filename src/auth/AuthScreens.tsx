import QRCode from 'qrcode'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { signInReason } from '../lib/authMemory'
import { AuthError, type TotpEnrolment } from './backend'
import { MIN_PASSWORD_LENGTH, passwordProblem } from './authFlow'
import { useAuth } from './AuthProvider'
import { APP_NAME, Mark } from '../shell/Brand'

export function message(e: unknown): string {
  if (e instanceof AuthError) {
    switch (e.code) {
      case 'invalid_credentials':
        return 'Email or password is wrong.'
      case 'email_not_confirmed':
        return 'Confirm your email first. Check your inbox for the link.'
      case 'network':
        return 'No connection. Signing in needs the internet once; after that the app works offline.'
      case 'signup_disabled':
        return 'New accounts are by invitation only. Ask the person who runs this Axolotl to add you.'
      case 'rate_limited':
        return 'Too many attempts. Wait a minute and try again.'
      default:
        return e.message
    }
  }
  return e instanceof Error ? e.message : String(e)
}

function Frame({ step, children }: { step?: 0 | 1 | 2; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <Mark />
          {APP_NAME}
        </div>
        {step !== undefined && (
          <div className="steps" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <i key={i} className={i < step ? 'd' : i === step ? 'c' : ''} />
            ))}
          </div>
        )}
        {children}
        <AuthFooter />
      </div>
    </main>
  )
}

function AuthFooter() {
  const reason = signInReason()
  return (
    <div className="auth-foot">
      {reason && (
        <p className="hint">
          <strong>Why am I signing in again?</strong> {reason}
        </p>
      )}
      <p className="hint">Version {import.meta.env.VITE_BUILD ?? 'dev'}</p>
    </div>
  )
}

// ------------------------------------------------------------------ sign in / up

export function SignInScreen({ allowSignUp = true, onNew }: { allowSignUp?: boolean; onNew?: () => void }) {
  const { flow, backend, refresh, linkProblem } = useAuth()
  const [mode, setMode] = useState<'in' | 'up' | 'forgot' | 'code'>(() => (backend.acceptCode && inviteInAddress() ? 'code' : 'in'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      if (mode === 'up') {
        const { needsEmailConfirmation } = await flow.signUp(email, password)
        if (needsEmailConfirmation) {
          setInfo('Account created. Open the confirmation link we emailed you, then sign in.')
          setMode('in')
        }
      } else {
        await flow.signIn(email, password)
      }
      await refresh()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  const weak = mode === 'up' && password.length > 0 ? passwordProblem(password) : null

  if (mode === 'forgot') return <ForgotPassword email={email} setEmail={setEmail} onBack={() => setMode('in')} />

  if (mode === 'code') return <AcceptCode email={email} onBack={() => setMode('in')} />

  return (
    <Frame step={0}>
      <div>
        <div className="eyebrow signal">Step 1 of 3 · password</div>
        <h1 className="h1">{mode === 'in' ? 'Sign in' : 'Create account'}</h1>
      </div>
      {allowSignUp && (
        <div className="seg" role="group" aria-label="Sign in or create account">
          <button type="button" aria-pressed={mode === 'in'} onClick={() => setMode('in')}>
            Sign in
          </button>
          <button type="button" aria-pressed={mode === 'up'} onClick={() => setMode('up')}>
            Create account
          </button>
        </div>
      )}
      {linkProblem && (
        <p className="error" role="alert">
          {linkProblem}
        </p>
      )}
      <form className="stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'up' ? MIN_PASSWORD_LENGTH : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === 'up' && <p className="hint">{weak ?? `At least ${MIN_PASSWORD_LENGTH} characters, with letters and a number.`}</p>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {info && <p className="notice" role="status">{info}</p>}
        <button className="btn primary block" disabled={busy || !email || !password || Boolean(weak)}>
          {busy ? 'Working…' : mode === 'in' ? 'Sign in' : 'Create account'}
        </button>
        {mode === 'in' && (
          <button type="button" className="linkbtn" onClick={() => (setError(null), setMode('forgot'))}>
            Forgot your password?
          </button>
        )}
        {mode === 'in' && backend.acceptCode && (
          <button type="button" className="linkbtn" onClick={() => (setError(null), setMode('code'))}>
            I have a code from an admin
          </button>
        )}
        {mode === 'in' && onNew && (
          <button type="button" className="linkbtn" onClick={onNew}>
            I am new here
          </button>
        )}
      </form>
      <p className="hint">Two-factor sign-in with an authenticator app is required. You set it up next.</p>
    </Frame>
  )
}

// ------------------------------------------------------------------ forgot password

/** In demo mode, what the fake server "emailed", so the code or link can be used. */
export function DemoInbox({ link = false }: { link?: boolean }) {
  const { backend, refresh } = useAuth()
  const mail = backend.demoInbox?.()
  if (!mail) return null
  return (
    <p className="notice" role="status">
      <strong>Demo, no email is sent.</strong> It would say: {mail}{' '}
      {link && backend.demoOpenResetLink && (
        <button type="button" className="linkbtn" onClick={() => void backend.demoOpenResetLink!().then(refresh)}>
          Open the link
        </button>
      )}
    </p>
  )
}

/** The code in an invitation's link: …/axolotl/#invite=K7QM-4XWD-9TRA. */
export const inviteInAddress = () => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('invite')

const clearAddress = () => inviteInAddress() && history.replaceState(null, '', window.location.pathname + window.location.search)

/** The code, the email address it was made for, and the password you want. */
export function CodeForm({
  first,
  onAccept,
}: {
  first?: { code?: string; email?: string; password?: string }
  onAccept: (email: string, code: string, password: string) => Promise<unknown>
}) {
  const [code, setCode] = useState(first?.code ?? '')
  const [email, setEmail] = useState(first?.email ?? '')
  const [password, setPassword] = useState(first?.password ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const weak = password.length > 0 ? passwordProblem(password) : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await onAccept(email, code, password)
      clearAddress()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <p className="hint" style={{ color: 'var(--ink)' }}>
        Use the email address the code was made for, and choose the password you will sign in with.
      </p>
      <div className="field">
        <label htmlFor="invite-code">Code</label>
        <input id="invite-code" className="input mono" autoComplete="off" autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="invite-email">Email</label>
        <input id="invite-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="invite-password">New password</label>
        <input id="invite-password" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="hint">{weak ?? `At least ${MIN_PASSWORD_LENGTH} characters, with letters and a number.`}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary block" disabled={busy || !code.trim() || !email.trim() || !password || Boolean(weak)}>
        {busy ? 'Working…' : 'Continue'}
      </button>
    </form>
  )
}

/** An invitation, or a reset an admin made, outside the guided sign-up. */
function AcceptCode({ email, onBack }: { email: string; onBack: () => void }) {
  const { flow, refresh } = useAuth()
  return (
    <Frame step={0}>
      <div>
        <div className="eyebrow signal">Step 1 of 3 · your code</div>
        <h1 className="h1">Welcome to {APP_NAME}</h1>
      </div>
      <CodeForm first={{ code: inviteInAddress() ?? '', email }} onAccept={(e, c, p) => flow.acceptCode(e, c, p).then(refresh)} />
      <button type="button" className="linkbtn" onClick={() => (clearAddress(), onBack())}>
        Back to sign in
      </button>
    </Frame>
  )
}

function ForgotPassword({ email, setEmail, onBack }: { email: string; setEmail: (e: string) => void; onBack: () => void }) {
  const { flow } = useAuth()
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await flow.requestPasswordReset(email)
      setSent(true)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Frame step={0}>
      <div>
        <div className="eyebrow signal">Forgot password</div>
        <h1 className="h1">{sent ? 'Check your email' : 'Reset your password'}</h1>
      </div>
      {!sent ? (
        <form className="stack" onSubmit={send} noValidate>
          <div className="field">
            <label htmlFor="reset-email">Email</label>
            <input id="reset-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary block" disabled={busy || !email}>
            {busy ? 'Sending…' : 'Email me a reset link'}
          </button>
        </form>
      ) : (
        <div className="stack">
          <p className="hint" style={{ color: 'var(--ink)' }}>
            If {email.trim()} has an account, an email called “Reset Your Password” is on its way. Open its link on this device. You then confirm with your authenticator app as usual and choose the new password.
          </p>
          <p className="hint">The link works once, for an hour. Not there after a few minutes? Look in spam, or send it again.</p>
          <DemoInbox link />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="btn block" disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send the link again'}
          </button>
        </div>
      )}
      <button type="button" className="linkbtn" onClick={onBack}>
        Back to sign in
      </button>
    </Frame>
  )
}

/** Opened from a reset link, past the authenticator: choose the new password. */
export function SetPasswordScreen({ email }: { email: string }) {
  const { flow, refresh } = useAuth()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const weak = password.length > 0 ? passwordProblem(password) : null
  const mismatch = again && again !== password ? 'The two passwords are not the same.' : null

  const go = (fn: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await fn()
      await refresh()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Frame step={2}>
      <div>
        <div className="eyebrow signal">Reset password</div>
        <h1 className="h1">Choose a new password</h1>
      </div>
      <form className="stack" onSubmit={go(() => flow.setNewPassword(password))} noValidate>
        <p className="hint" style={{ color: 'var(--ink)' }}>For {email}.</p>
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <div className="field">
          <label htmlFor="new-password">New password</label>
          <input id="new-password" className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="hint">{weak ?? `At least ${MIN_PASSWORD_LENGTH} characters, with letters and a number.`}</p>
        </div>
        <div className="field">
          <label htmlFor="new-password-again">New password again</label>
          <input id="new-password-again" className="input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
          {mismatch && <p className="hint">{mismatch}</p>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || !password || again !== password || Boolean(weak)}>
          {busy ? 'Saving…' : 'Set new password'}
        </button>
        <button type="button" className="linkbtn" disabled={busy} onClick={() => void go(() => flow.keepOldPassword())()}>
          Keep my old password
        </button>
      </form>
    </Frame>
  )
}

// ------------------------------------------------------------------ TOTP enrolment

function useQr(enrolment: TotpEnrolment | null) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!enrolment) return
    if (enrolment.qrCode) {
      setSrc(enrolment.qrCode.startsWith('data:') ? enrolment.qrCode : `data:image/svg+xml;utf8,${encodeURIComponent(enrolment.qrCode)}`)
      return
    }
    void QRCode.toDataURL(enrolment.uri, { margin: 0, width: 336, errorCorrectionLevel: 'M' }).then(setSrc)
  }, [enrolment])
  return src
}

/** The codes, shown once. Going on needs the box ticked. */
export function RecoveryCodesList({ codes, email, onDone }: { codes: string[]; email: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  const text = `${APP_NAME} recovery codes for ${email}\nEach code works once. Keep them somewhere safe and offline.\n\n${codes.join('\n')}\n`
  return (
    <>
      <p className="hint" style={{ color: 'var(--ink)', fontSize: 14 }}>
        If you lose your phone, one of these codes lets you back in. Each works once. They are not shown again, and any older codes no longer work.
      </p>
      <ul className="codes" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="actions" style={{ paddingTop: 0 }}>
        <a className="btn" download="axolotl-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>
          Download .txt
        </a>
        <button className="btn" type="button" onClick={() => void navigator.clipboard?.writeText(text)}>
          Copy
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I have saved my recovery codes somewhere safe.
      </label>
      <button className="btn primary block" disabled={!saved} onClick={onDone}>
        Continue
      </button>
    </>
  )
}

export function RecoveryCodesScreen({ codes }: { codes: string[] }) {
  const { state, setRecoveryCodes } = useAuth()
  const email = state && 'session' in state ? state.session.email : ''
  return (
    <Frame step={2}>
      <div>
        <div className="eyebrow signal">Recovery codes</div>
        <h1 className="h1">Save these codes</h1>
      </div>
      <RecoveryCodesList codes={codes} email={email} onDone={() => setRecoveryCodes(null)} />
    </Frame>
  )
}

/** The QR code and the first code from the authenticator. */
export function EnrolForm({ start, onVerify, firstCode = '' }: { start: () => Promise<TotpEnrolment>; onVerify: (factorId: string, code: string) => Promise<unknown>; firstCode?: string }) {
  const [enrolment, setEnrolment] = useState<TotpEnrolment | null>(null)
  const [code, setCode] = useState(firstCode)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const started = useRef(false)
  const qr = useQr(enrolment)

  useEffect(() => {
    if (started.current) return
    started.current = true
    start().then(setEnrolment, (e) => setError(message(e)))
  }, [start])

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!enrolment) return
    setBusy(true)
    setError(null)
    try {
      await onVerify(enrolment.factorId, code)
    } catch (err) {
      setError(message(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="hint" style={{ color: 'var(--ink)', fontSize: 14 }}>
        Scan this with an authenticator app (Apple Passwords, 1Password, Google Authenticator…), then type the 6-digit code it shows.
      </p>
      {enrolment ? (
        <div className="qr">
          {qr && <img src={qr} alt="QR code for your authenticator app" />}
          <div className="field" style={{ flex: 1, minWidth: 180 }}>
            <label>Or enter this key by hand</label>
            <div className="secret mono" data-testid="totp-secret">
              {enrolment.secret}
            </div>
          </div>
        </div>
      ) : (
        !error && <p className="hint">Preparing…</p>
      )}
      <form className="stack" onSubmit={verify}>
        <div className="field">
          <label htmlFor="code">6-digit code</label>
          <input
            id="code"
            className="input code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
          />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || !enrolment || code.replace(/\D/g, '').length !== 6}>
          {busy ? 'Checking…' : 'Verify and turn on'}
        </button>
      </form>
    </>
  )
}

/** Setting up the authenticator for the signed-in account, wherever it is asked. */
export function useEnrolment() {
  const { flow, refresh, setRecoveryCodes, hold } = useAuth()
  return {
    start: useCallback(() => flow.startEnrolment(), [flow]),
    onVerify: async (factorId: string, code: string) => {
      setRecoveryCodes(await hold(() => flow.finishEnrolment(factorId, code)))
      await refresh()
    },
  }
}

export function EnrolScreen() {
  const { flow, refresh } = useAuth()
  return (
    <Frame step={1}>
      <div>
        <div className="eyebrow signal">Step 2 of 3 · authenticator</div>
        <h1 className="h1">Set up two-factor sign-in</h1>
      </div>
      <EnrolForm {...useEnrolment()} />
      <button className="linkbtn" type="button" onClick={() => void flow.signOut().then(refresh)}>
        Sign out
      </button>
    </Frame>
  )
}

// ------------------------------------------------------------------ TOTP challenge

export function ChallengeScreen({ factorId }: { factorId: string }) {
  const { flow, refresh } = useAuth()
  const [useRecovery, setUseRecovery] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (useRecovery) await flow.useRecoveryCode(code)
      else await flow.verify(factorId, code)
      await refresh()
    } catch (err) {
      setError(message(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Frame step={1}>
      <div>
        <div className="eyebrow signal">Step 2 of 2 · {useRecovery ? 'recovery code' : 'authenticator'}</div>
        <h1 className="h1">{useRecovery ? 'Use a recovery code' : 'Enter your code'}</h1>
      </div>
      <p className="hint" style={{ color: 'var(--ink)', fontSize: 14 }}>
        {useRecovery
          ? 'Type one of the codes you saved when you set up two-factor sign-in. It removes the lost authenticator, and you set up a new one next.'
          : 'Open your authenticator app and type the 6-digit code for Axolotl.'}
      </p>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <label htmlFor="code">{useRecovery ? 'Recovery code' : '6-digit code'}</label>
          {useRecovery ? (
            <input id="code" className="input mono" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX" />
          ) : (
            <input
              id="code"
              className="input code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
            />
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || (!useRecovery && code.replace(/\D/g, '').length !== 6) || (useRecovery && code.trim().length < 10)}>
          {busy ? 'Checking…' : useRecovery ? 'Use recovery code' : 'Verify'}
        </button>
      </form>
      <div className="actions" style={{ justifyContent: 'space-between', paddingTop: 0 }}>
        <button
          className="linkbtn"
          type="button"
          onClick={() => {
            setUseRecovery(!useRecovery)
            setCode('')
            setError(null)
          }}
        >
          {useRecovery ? 'Use authenticator code' : 'Lost your phone? Use a recovery code'}
        </button>
        <button className="linkbtn" type="button" onClick={() => void flow.signOut().then(refresh)}>
          Sign out
        </button>
      </div>
    </Frame>
  )
}
