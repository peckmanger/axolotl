import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AvatarChoice } from '../account/Avatar'
import type { Avatar } from '../domain/avatars'
import { errorText } from '../lib/useAction'
import type { Browser, Os } from '../lib/platform'
import { APP_NAME, Mark } from '../shell/Brand'
import { Puller } from './Puller'

// The pages of the guided sign-up (V2.33.0). They know nothing about
// accounts: the real sign-up and the admin's preview hand them what to do.

export const TITLES = ['Welcome', 'Stay signed in', 'Install the app', 'Open the app', 'Create your account', 'Second factor', 'Your name and lab']
/** An iPhone keeps an installed app apart from its browser, so the account is made on a computer and the phone only signs in. */
export const PHONE_TITLES = ['Welcome', 'Install the app', 'Open the app']

export const isPhone = (os: Os) => os === 'ios' || os === 'android'

export function WelcomePage({
  step,
  titles = TITLES,
  title,
  onBack,
  onOut,
  children,
}: {
  step: number
  titles?: string[]
  title?: string
  onBack?: () => void
  /** Set once the last step is done: the axolotl pulls the bar full and leaves. */
  onOut?: () => void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  const name = title ?? titles[step]
  // A new page starts at its heading, for the eye and for a screen reader.
  useEffect(() => {
    if (first.current) first.current = false
    else heading.current?.focus({ preventScroll: true })
  }, [name])
  // Back to the top, where the axolotl walks: a long form ends far below it.
  const page = useRef<HTMLElement>(null)
  const leaving = !!onOut
  useEffect(() => {
    page.current?.scrollIntoView?.()
  }, [name, leaving])
  return (
    <main className="welcome" ref={page}>
      <Puller step={step} of={titles.length} onOut={onOut} />
      <div className="welcome-card" inert={!!onOut}>
        <div className="welcome-top">
          <span className="eyebrow signal">
            Step {step + 1} of {titles.length}
          </span>
          <span className="welcome-brand">
            <Mark />
            {APP_NAME}
          </span>
        </div>
        <h1 className="h1" ref={heading} tabIndex={-1}>
          {name}
        </h1>
        {children}
        {onBack && (
          <button type="button" className="linkbtn" onClick={onBack}>
            Back
          </button>
        )}
      </div>
    </main>
  )
}

/** A button that puts something on the clipboard and says so. */
function Copy({ text, children }: { text: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}>
      {copied ? 'Copied' : children}
    </button>
  )
}

export function WelcomeStep({ phone, code, onStart, onAbout, onHave }: { phone: boolean; code?: string; onStart: () => void; onAbout: () => void; onHave: () => void }) {
  return (
    <>
      <p className="welcome-lead">{APP_NAME} is your lab companion: plan an experiment, run it at the bench, and the lab book writes itself.</p>
      {phone ? (
        <>
          <p>Start on your computer. Open your invitation there and make your account. Then come back here and put {APP_NAME} on this phone.</p>
          {code && <Copy text={window.location.href}>Copy my invitation link</Copy>}
        </>
      ) : code ? (
        <p>Your invitation is in the link you opened, so you can start right away. It takes about five minutes, and you need your phone.</p>
      ) : (
        <p>Access is by invitation. Ask Amith for one.</p>
      )}
      <button type="button" className="btn primary block" onClick={onStart}>
        {phone ? 'I have an account, install it here' : 'Get started'}
      </button>
      <div className="welcome-links">
        <button type="button" className="linkbtn" onClick={onAbout}>
          What is {APP_NAME}?
        </button>
        <button type="button" className="linkbtn" onClick={onHave}>
          I already have an account
        </button>
      </div>
    </>
  )
}

export function StaySignedInStep({ browser, onNext }: { browser: Browser; onNext: () => void }) {
  if (browser === 'other')
    return (
      <>
        <p>
          {APP_NAME} keeps your lab book in a folder on your computer, and only Chrome and Edge can do that. Copy this page&rsquo;s address and open it in one of them.
        </p>
        <Copy text={window.location.href}>Copy the address</Copy>
        <button type="button" className="linkbtn" onClick={onNext}>
          Carry on in this browser, without a folder
        </button>
      </>
    )
  const edge = browser === 'edge'
  return (
    <>
      <p>{edge ? 'Edge' : 'Chrome'} can forget you every time it closes. One setting decides that, so check it once.</p>
      {edge ? (
        <ol className="welcome-list">
          <li>
            Open the <b>⋯</b> menu at the top right, then <b>Settings</b>.
          </li>
          <li>
            Choose <b>Privacy, search, and services</b>, then <b>Clear browsing data</b>.
          </li>
          <li>
            Open <b>Choose what to clear every time you close the browser</b>.
          </li>
          <li>
            Leave <b>Cookies and other site data</b> switched off.
          </li>
        </ol>
      ) : (
        <ol className="welcome-list">
          <li>
            Open the <b>⋮</b> menu at the top right, then <b>Settings</b>.
          </li>
          <li>
            Choose <b>Privacy and security</b>, then <b>Site settings</b>.
          </li>
          <li>
            Open <b>Additional content settings</b>, then <b>On-device site data</b>.
          </li>
          <li>
            Choose <b>Allow sites to save data on your device</b>.
          </li>
        </ol>
      )}
      <button type="button" className="btn primary block" onClick={onNext}>
        It is set
      </button>
    </>
  )
}

export function InstallStep({ os, browser, install, installed, onNext }: { os: Os; browser: Browser; install: (() => Promise<boolean>) | null; installed: boolean; onNext: () => void }) {
  const next = useRef(onNext)
  next.current = onNext
  useEffect(() => {
    if (installed) next.current()
  }, [installed])

  if (isPhone(os))
    return (
      <>
        <p>{APP_NAME} sits on your home screen like any other app.</p>
        {install ? (
          <button type="button" className="btn primary block" onClick={() => void install().then((yes) => yes && onNext())}>
            Install {APP_NAME}
          </button>
        ) : (
          <>
            {os === 'ios' ? (
              <ol className="welcome-list">
                <li>
                  In Safari, tap <b>Share</b>, the square with the arrow. It can be behind <b>⋯</b>.
                </li>
                <li>
                  Scroll down and tap <b>Add to Home Screen</b>.
                </li>
                <li>
                  Tap <b>Add</b>.
                </li>
              </ol>
            ) : (
              <ol className="welcome-list">
                <li>
                  In Chrome, open the <b>⋮</b> menu.
                </li>
                <li>
                  Tap <b>Add to Home screen</b>, then <b>Install</b>.
                </li>
              </ol>
            )}
            <button type="button" className="btn primary block" onClick={onNext}>
              It is installed
            </button>
          </>
        )}
      </>
    )

  const byHand =
    browser === 'edge' ? (
      <>
        Open the <b>⋯</b> menu, then <b>More tools</b>, <b>Apps</b>, <b>Install this site as an app</b>.
      </>
    ) : (
      <>
        Open the <b>⋮</b> menu, then <b>Cast, save, and share</b>, <b>Install page as app</b>.
      </>
    )
  return (
    <>
      <p>
        {APP_NAME} gets its own window and its own icon{os === 'mac' ? ' in the Dock' : os === 'windows' ? ' in the Start menu' : ''}, and opens without a connection.
      </p>
      {browser === 'other' ? (
        <p>This browser has no install that works with {APP_NAME}. You can carry on in the tab.</p>
      ) : install ? (
        <button type="button" className="btn primary block" onClick={() => void install().then((yes) => yes && onNext())}>
          Install {APP_NAME}
        </button>
      ) : (
        <p>{byHand} If the menu offers to open {APP_NAME} instead, it is installed already.</p>
      )}
      <button type="button" className={install ? 'linkbtn' : 'btn primary block'} onClick={onNext}>
        {browser === 'other' ? 'Carry on' : 'It is installed'}
      </button>
    </>
  )
}

export function OpenStep({ os, elsewhere = false, onHere }: { os: Os; /** The other window has got further than this one. */ elsewhere?: boolean; onHere: () => void }) {
  if (elsewhere)
    return (
      <>
        <p>{APP_NAME} is open in its own window and carries on there. You can close this tab.</p>
        <button type="button" className="linkbtn" onClick={onHere}>
          Carry on here instead
        </button>
      </>
    )
  if (isPhone(os))
    return (
      <>
        <p>Go to your home screen and tap the {APP_NAME} icon. Sign in there with your email, your password and a code from your authenticator app.</p>
        <button type="button" className="linkbtn" onClick={onHere}>
          Sign in here instead
        </button>
      </>
    )
  return (
    <>
      <p>The rest happens in {APP_NAME}&rsquo;s own window. If it has not opened by itself:</p>
      <ol className="welcome-list">
        {os === 'windows' ? (
          <>
            <li>
              Press the <b>Windows</b> key and type <b>{APP_NAME}</b>.
            </li>
            <li>
              Press <b>Enter</b>. Right-click its icon in the taskbar to pin it.
            </li>
          </>
        ) : os === 'mac' ? (
          <>
            <li>
              Press <b>⌘ Space</b> and type <b>{APP_NAME}</b>.
            </li>
            <li>
              Press <b>Return</b>. Right-click its icon in the Dock, then <b>Options</b>, to keep it there.
            </li>
          </>
        ) : (
          <li>
            Look for <b>{APP_NAME}</b> among your apps and open it.
          </li>
        )}
      </ol>
      <button type="button" className="linkbtn" onClick={onHere}>
        Carry on in this tab instead
      </button>
    </>
  )
}

export interface You {
  name: string
  avatar: Avatar
  /** The lab you would like to be in. */
  lab: string | null
}

export function YouStep({ first, labs, onSave, onLater }: { first: You; labs: { id: string; name: string }[]; onSave: (you: You) => Promise<unknown>; onLater?: () => void }) {
  const [you, setYou] = useState(first)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const given = labs.find((l) => l.id === first.lab)
  const asked = you.lab !== first.lab ? labs.find((l) => l.id === you.lab) : undefined
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await onSave({ ...you, name: you.name.trim() })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field">
        <label htmlFor="you-name">Your name</label>
        <input id="you-name" className="input" maxLength={80} autoComplete="name" value={you.name} onChange={(e) => setYou({ ...you, name: e.target.value })} />
        <p className="hint">Others see your name and your animal, never your email address.</p>
      </div>
      {labs.length > 0 && (
        <div className="field">
          <label htmlFor="you-lab">Your lab</label>
          <select id="you-lab" className="input" value={you.lab ?? ''} onChange={(e) => setYou({ ...you, lab: e.target.value || null })}>
            {!given && <option value="">No lab for now</option>}
            {labs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <p className="hint">{asked ? `An admin has to let you into ${asked.name}. They see your request.` : given ? 'This comes from your invitation.' : 'You can ask to join one later, in Settings.'}</p>
        </div>
      )}
      <AvatarChoice mine={you.avatar} save={(avatar) => setYou({ ...you, avatar })} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary block" disabled={busy || !you.name.trim()}>
        {busy ? 'Saving…' : 'Finish'}
      </button>
      {error && onLater && (
        <button type="button" className="linkbtn" onClick={onLater}>
          Do this later, in Settings
        </button>
      )}
    </form>
  )
}
