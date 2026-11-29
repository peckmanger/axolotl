import type { AuthState } from '../auth/authFlow'

// Small notes kept in this browser about signing in:
//   * the last fully signed-in state, so the app can open offline;
//   * why the app last asked you to sign in again when you hadn't signed out,
//     shown on the sign-in screen to make that problem easy to pin down.

const LAST = 'axolotl:last-signed-in'
const REASON = 'axolotl:signin-reason'

const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    // storage blocked
  }
}

export function lastReady(): AuthState | null {
  try {
    const s = JSON.parse(read(LAST) ?? 'null') as AuthState | null
    return s?.status === 'ready' ? s : null
  } catch {
    return null
  }
}

/** Call with every new state. Notes an unexpected sign-out (you were signed in and didn't sign out). */
export function noteState(s: AuthState, error?: string) {
  if (s.status === 'ready') {
    write(LAST, JSON.stringify(s))
    write(REASON, null)
    return
  }
  if (!lastReady()) return
  const when = new Date().toLocaleString('en-GB')
  if (error) write(REASON, `${when}: the sign-in check failed (${error}).`)
  else if (s.status === 'signed_out') write(REASON, `${when}: no saved sign-in was found in this browser. Chrome may be clearing site data when it closes.`)
  else if (s.status === 'challenge_mfa') write(REASON, `${when}: the saved sign-in had lost its authenticator step.`)
  if (s.status === 'signed_out') write(LAST, null)
}

/** A deliberate sign-out: forget everything, no reason to show. */
export function forgetSignIn() {
  write(LAST, null)
  write(REASON, null)
}

export const signInReason = () => read(REASON)
