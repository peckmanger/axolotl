import {
  generateRecoveryCodes,
  hashRecoveryCode,
} from '../../supabase/functions/_shared/recovery'
import { forgetSignIn } from '../lib/authMemory'
import { AuthError, type AuthBackend, type AuthSession, type TotpEnrolment } from './backend'

// The app requires two-factor sign-in. Every session walks this state machine:
//
//   signed_out ──password──▶ enrol_mfa ──first code──▶ ready (aal2)
//                   │                                      ▲
//                   └──────▶ challenge_mfa ──code──────────┘
//
// A signed-in user without a verified TOTP factor must enrol one before
// anything else. A user with one must enter a code (or spend a recovery
// code, which removes the lost factor and sends them back to enrolment).

export type AuthState =
  | { status: 'signed_out' }
  | { status: 'enrol_mfa'; session: AuthSession }
  | { status: 'challenge_mfa'; session: AuthSession; factorId: string }
  | { status: 'ready'; session: AuthSession }

export const MIN_PASSWORD_LENGTH = 12

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Use letters and at least one number.'
  return null
}

export function normaliseTotpCode(input: string): string {
  return input.replace(/\D/g, '')
}

export class AuthFlow {
  constructor(private backend: AuthBackend) {}

  /**
   * A new password chosen with an emailed reset code. It is set only once
   * two-factor has been passed as well, so the code alone never changes it.
   */
  private pendingPassword: string | null = null
  /** What happened to it, for the app to say once. */
  private passwordNotice: { ok: boolean; text: string } | null = null

  async state(): Promise<AuthState> {
    const session = await this.backend.getSession()
    if (!session) return { status: 'signed_out' }
    const verified = (await this.backend.listTotpFactors()).filter((f) => f.status === 'verified')
    if (verified.length === 0) return { status: 'enrol_mfa', session }
    if (session.aal !== 'aal2') return { status: 'challenge_mfa', session, factorId: verified[0].id }
    if (this.pendingPassword) {
      const pw = this.pendingPassword
      this.pendingPassword = null
      try {
        await this.backend.updatePassword(pw)
        this.passwordNotice = { ok: true, text: 'Your new password is set. Use it next time you sign in.' }
      } catch (e) {
        this.passwordNotice = { ok: false, text: `Your new password was not saved (${e instanceof Error ? e.message : String(e)}). Set it in Settings → Security.` }
      }
    }
    return { status: 'ready', session }
  }

  /** The result of a password reset, once. */
  takePasswordNotice() {
    const n = this.passwordNotice
    this.passwordNotice = null
    return n
  }

  /** Forgot password, step 1: a code to the address (sent whether or not it has an account). */
  async requestPasswordReset(email: string) {
    const e = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(e)) throw new AuthError('unknown', 'Enter the email address you sign in with.')
    await this.backend.sendPasswordResetCode(e)
  }

  /** Forgot password, step 2: the code and the new password. Two-factor follows, then the password is set. */
  async resetPassword(email: string, code: string, password: string): Promise<AuthState> {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    const digits = normaliseTotpCode(code)
    if (digits.length < 6) throw new AuthError('invalid_code', 'Enter the code from the email.')
    await this.backend.verifyPasswordResetCode(email.trim().toLowerCase(), digits)
    this.pendingPassword = password
    return this.state()
  }

  /** Signed in: a code to confirm a password change. */
  async requestPasswordChangeCode() {
    await this.backend.sendReauthenticationCode()
  }

  async changePassword(code: string, password: string) {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    const digits = normaliseTotpCode(code)
    if (digits.length < 6) throw new AuthError('invalid_code', 'Enter the code from the email.')
    await this.backend.updatePassword(password, digits)
  }

  async signUp(email: string, password: string) {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    return this.backend.signUp(email.trim().toLowerCase(), password)
  }

  async signIn(email: string, password: string): Promise<AuthState> {
    await this.backend.signIn(email.trim().toLowerCase(), password)
    return this.state()
  }

  async signOut() {
    forgetSignIn()
    await this.backend.signOut()
  }

  /** Starts a fresh enrolment, clearing any half-finished one first. */
  async startEnrolment(friendlyName = 'Authenticator'): Promise<TotpEnrolment> {
    for (const f of await this.backend.listTotpFactors()) {
      if (f.status === 'unverified') await this.backend.unenrollFactor(f.id)
    }
    return this.backend.enrollTotp(friendlyName)
  }

  /**
   * Confirms the first code from the authenticator. Returns the one-time
   * recovery codes, which are shown once and only their hashes are stored.
   */
  async finishEnrolment(factorId: string, code: string): Promise<string[]> {
    await this.verify(factorId, code)
    return this.regenerateRecoveryCodes()
  }

  async verify(factorId: string, code: string): Promise<AuthState> {
    const digits = normaliseTotpCode(code)
    if (digits.length !== 6) throw new AuthError('invalid_code', 'Enter the 6-digit code.')
    await this.backend.verifyTotp(factorId, digits)
    return this.state()
  }

  async regenerateRecoveryCodes(): Promise<string[]> {
    const codes = generateRecoveryCodes()
    await this.backend.replaceRecoveryCodes(await Promise.all(codes.map(hashRecoveryCode)))
    return codes
  }

  async useRecoveryCode(code: string): Promise<AuthState> {
    await this.backend.redeemRecoveryCode(code)
    return this.state()
  }
}
