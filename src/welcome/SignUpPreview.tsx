import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CodeForm, EnrolForm, RecoveryCodesList } from '../auth/AuthScreens'
import { ANIMALS, AVATAR_COLOURS } from '../domain/avatars'
import { detectOs, type Os } from '../lib/platform'
import { AboutPage } from './AboutPage'
import { Finale } from './Finale'
import { STEP } from './progress'
import { backToStart } from './Puller'
import { InstallStep, isPhone, OpenStep, PHONE_TITLES, StaySignedInStep, WelcomePage, WelcomeStep, YouStep } from './steps'

// Settings → Admin → Preview the sign-up: the same pages on a made-up
// account. Nothing here can reach the server, because nothing is handed to it.

const EXAMPLE = { code: 'K7QM-4XWD-9TRA', email: 'lena@example.org', password: 'example-password-1' }
const SECRET = 'EXAMPLEONLYEXAMPLEONLYEXAMPLEONL'
const CODES = ['AXOLO-TL001', 'AXOLO-TL002', 'AXOLO-TL003', 'AXOLO-TL004', 'AXOLO-TL005', 'AXOLO-TL006', 'AXOLO-TL007', 'AXOLO-TL008']
const LABS = [
  { id: 'a', name: 'Example lab' },
  { id: 'b', name: 'Another lab' },
]
const nothing = async () => undefined

export function SignUpPreview({ onClose }: { onClose: () => void }) {
  const here = detectOs()
  const [os, setOs] = useState<Os>(here)
  const [step, setStep] = useState(0)
  const [part, setPart] = useState<'about' | 'codes' | 'leaving' | 'finale' | null>(null)
  const phone = isPhone(os)
  const go = (n: number) => (setPart(null), setStep(n))
  const restart = (as: Os = os) => {
    backToStart()
    setOs(as)
    go(0)
  }

  useEffect(() => {
    backToStart()
    const app = document.getElementById('root')
    app?.setAttribute('inert', '')
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => {
      backToStart()
      app?.removeAttribute('inert')
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])

  const enrol = useCallback(async () => ({ factorId: 'example', secret: SECRET, uri: `otpauth://totp/Axolotl:example?secret=${SECRET}&issuer=Axolotl` }), [])

  const page =
    part === 'finale' ? (
      <Finale onLaunch={onClose} />
    ) : part === 'about' ? (
      <AboutPage onStart={() => go(1)} onBack={() => go(0)} />
    ) : (
      <WelcomePage
        step={step}
        titles={phone ? PHONE_TITLES : undefined}
        title={part === 'codes' ? 'Save these codes' : undefined}
        onBack={step ? () => go(part === 'codes' ? step : step - 1) : undefined}
        onOut={part === 'leaving' ? () => setPart('finale') : undefined}
      >
        {step === 0 && <WelcomeStep phone={phone} code={EXAMPLE.code} onStart={() => go(1)} onAbout={() => setPart('about')} onHave={() => go(phone ? 2 : STEP.account)} />}
        {phone ? (
          <>
            {step === 1 && <InstallStep os={os} browser="other" install={null} installed={false} onNext={() => go(2)} />}
            {step === 2 && <OpenStep os={os} onHere={onClose} />}
          </>
        ) : (
          <>
            {step === STEP.staySignedIn && <StaySignedInStep browser="chrome" onNext={() => go(2)} />}
            {step === STEP.install && <InstallStep os={os} browser="chrome" install={async () => true} installed={false} onNext={() => go(3)} />}
            {step === STEP.open && <OpenStep os={os} onHere={() => go(4)} />}
            {step === STEP.account && <CodeForm first={EXAMPLE} onAccept={async () => go(5)} />}
            {step === STEP.secondFactor &&
              (part === 'codes' ? <RecoveryCodesList codes={CODES} email={EXAMPLE.email} onDone={() => go(6)} /> : <EnrolForm start={enrol} firstCode="123456" onVerify={async () => setPart('codes')} />)}
            {step === STEP.you && (
              <YouStep first={{ name: 'Lena', avatar: { animal: ANIMALS[0].id, colour: AVATAR_COLOURS[0].hex }, lab: 'a' }} labs={LABS} onSave={() => nothing().then(() => setPart('leaving'))} />
            )}
          </>
        )}
      </WelcomePage>
    )

  return createPortal(
    <div className="signup-preview" role="dialog" aria-modal="true" aria-label="Preview of the sign-up">
      <div className="signup-preview-bar">
        <span className="grow">Preview. Nothing is created or sent.</span>
        <button type="button" className="linkbtn" onClick={() => restart(phone ? (isPhone(here) ? 'mac' : here) : 'ios')}>
          {phone ? 'Show it on a computer' : 'Show it on a phone'}
        </button>
        <button type="button" className="linkbtn" onClick={() => restart()}>
          Start over
        </button>
        <button type="button" className="linkbtn" autoFocus onClick={onClose}>
          Close
        </button>
      </div>
      {page}
    </div>,
    document.body,
  )
}
