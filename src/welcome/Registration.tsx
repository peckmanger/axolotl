import { useEffect, useState } from 'react'
import { useMyAvatar } from '../account/Avatar'
import { useAuth } from '../auth/AuthProvider'
import { CodeForm, EnrolForm, inviteInAddress, RecoveryCodesList, useEnrolment } from '../auth/AuthScreens'
import { defaultAvatar } from '../domain/avatars'
import { useLabState } from '../lab/useLab'
import { detectBrowser, detectOs } from '../lib/platform'
import { useStorage } from '../storage/StorageProvider'
import { AboutPage } from './AboutPage'
import { Finale } from './Finale'
import { readProgress, STEP, useInstall, useOwnWindow, writeProgress } from './progress'
import { InstallStep, isPhone, OpenStep, PHONE_TITLES, StaySignedInStep, WelcomePage, WelcomeStep, YouStep } from './steps'

// The guided sign-up (V2.33.0): what somebody sees who opens Axolotl where
// nobody has signed in before. Steps one to six are here; the seventh needs
// the account to be open, so it is LastStep, inside the signed-in app.

const os = detectOs()
const browser = detectBrowser()

/** This tab stopped at "Open the app" and the other window signed in. It stays put rather than doing the same steps twice. */
let behind = false
export const leftBehind = () => behind

export function Registration({ onHave }: { onHave: () => void }) {
  return isPhone(os) ? <OnPhone onHave={onHave} /> : <OnComputer onHave={onHave} />
}

function OnPhone({ onHave }: { onHave: () => void }) {
  const [step, setStep] = useState(0)
  const [about, setAbout] = useState(false)
  const { install, installed } = useInstall()
  if (about) return <AboutPage onStart={() => setAbout(false)} onBack={() => setAbout(false)} />
  return (
    <WelcomePage step={step} titles={PHONE_TITLES} onBack={step ? () => setStep(step - 1) : undefined}>
      {step === 0 && <WelcomeStep phone code={inviteInAddress() ?? undefined} onStart={() => setStep(1)} onAbout={() => setAbout(true)} onHave={onHave} />}
      {step === 1 && <InstallStep os={os} browser={browser} install={install} installed={installed} onNext={() => setStep(2)} />}
      {step === 2 && <OpenStep os={os} onHere={onHave} />}
    </WelcomePage>
  )
}

function OnComputer({ onHave }: { onHave: () => void }) {
  const { state, flow, refresh, recoveryCodes, setRecoveryCodes } = useAuth()
  const [saved] = useState(readProgress)
  const [code] = useState(() => inviteInAddress() ?? saved?.code)
  const [reached, setReached] = useState(saved?.step ?? 0)
  const [about, setAbout] = useState(false)
  const { install, installed } = useInstall()
  const enrolment = useEnrolment()
  const ownWindow = useOwnWindow()
  const signedIn = state?.status !== 'signed_out'

  // In the app's own window the steps about the browser are behind you.
  const from = ownWindow ? Math.max(reached, STEP.account) : reached
  // The account decides the rest. A tab left behind at "Open the app" stays
  // there when the other window signs in: both would ask for an authenticator
  // of their own, and the second would undo the first.
  const step = from < STEP.account ? from : signedIn ? STEP.secondFactor : STEP.account
  useEffect(() => {
    if (step || code) writeProgress({ step, code: step < STEP.secondFactor ? code : undefined })
  }, [step, code])

  useEffect(() => {
    behind = signedIn && step < STEP.account
  }, [signedIn, step])

  const back = step > 0 && step <= STEP.account && !ownWindow ? () => setReached(step - 1) : undefined
  if (about && step === 0) return <AboutPage onStart={() => (setAbout(false), setReached(1))} onBack={() => setAbout(false)} />
  return (
    <WelcomePage step={step} title={recoveryCodes ? 'Save these codes' : undefined} onBack={back}>
      {step === STEP.welcome && <WelcomeStep phone={false} code={code} onStart={() => setReached(1)} onAbout={() => setAbout(true)} onHave={onHave} />}
      {step === STEP.staySignedIn && <StaySignedInStep browser={browser} onNext={() => setReached(2)} />}
      {step === STEP.install && <InstallStep os={os} browser={browser} install={install} installed={installed} onNext={() => setReached(3)} />}
      {step === STEP.open && <OpenStep os={os} elsewhere={signedIn} onHere={() => (state?.status === 'ready' ? location.reload() : setReached(STEP.account))} />}
      {step === STEP.account && (
        <>
          <CodeForm first={{ code }} onAccept={(e, c, p) => flow.acceptCode(e, c, p).then(refresh)} />
          <button type="button" className="linkbtn" onClick={onHave}>
            I already have an account
          </button>
        </>
      )}
      {step === STEP.secondFactor &&
        (recoveryCodes ? (
          <RecoveryCodesList
            codes={recoveryCodes}
            email={state && 'session' in state ? state.session.email : ''}
            onDone={() => {
              writeProgress({ step: STEP.you })
              setRecoveryCodes(null)
            }}
          />
        ) : (
          <>
            <EnrolForm {...enrolment} />
            <button className="linkbtn" type="button" onClick={() => void flow.signOut().then(refresh)}>
              Sign out
            </button>
          </>
        ))}
    </WelcomePage>
  )
}

/** Step seven, the walk out of the picture, and the black last screen. */
export function LastStep({ userId, onDone }: { userId: string; onDone: () => void }) {
  const { backend, refresh } = useAuth()
  const { storage } = useStorage()
  const lab = useLabState()
  const avatar = useMyAvatar()
  const [asked, setAsked] = useState(false)
  const [stage, setStage] = useState<'you' | 'leaving' | 'finale'>('you')
  useEffect(() => {
    // The labs to choose from come from the server, on this device's first round.
    void (storage.lab?.refresh() ?? Promise.resolve()).catch(() => undefined).then(() => setAsked(true))
  }, [storage])
  const finish = () => {
    writeProgress(null)
    setStage('leaving')
  }
  if (stage === 'finale') return <Finale onLaunch={onDone} />
  return (
    <WelcomePage step={STEP.you} onOut={stage === 'leaving' ? () => setStage('finale') : undefined}>
      {!asked ? (
        <p className="hint" role="status">
          Opening your account…
        </p>
      ) : (
        <YouStep
          first={{ name: lab?.name ?? '', avatar: avatar ?? defaultAvatar(userId), lab: lab?.lab?.id ?? null }}
          labs={lab?.labs ?? []}
          onLater={finish}
          onSave={async (you) => {
            if (storage.lab) await storage.lab.remote.saveProfile(userId, { display_name: you.name, avatar: { ...you.avatar }, wants_lab: you.lab === (lab?.lab?.id ?? null) ? null : you.lab })
            await backend.setAvatar(you.avatar)
            void storage.lab?.refresh().catch(() => undefined)
            await refresh()
            finish()
          }}
        />
      )}
    </WelcomePage>
  )
}
