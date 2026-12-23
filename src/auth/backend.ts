// The small slice of an auth server the app needs. Implemented by Supabase in
// production and by an in-memory server in demo mode and tests.

export type Aal = 'aal1' | 'aal2'

export interface AuthSession {
  userId: string
  email: string
  aal: Aal
  /** The profile picture (V2.6.0), from the account's metadata. Missing until first chosen or assigned. */
  avatar?: { animal: string; colour: string } | null
}

export interface TotpFactor {
  id: string
  friendlyName: string
  status: 'verified' | 'unverified'
}

export interface TotpEnrolment {
  factorId: string
  /** otpauth:// URI that authenticator apps understand. */
  uri: string
  /** Base32 secret, for typing in by hand. */
  secret: string
  /** SVG or PNG data URL of the QR code, when the server provides one. */
  qrCode?: string
}

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'weak_password'
  | 'user_exists'
  | 'invalid_code'
  | 'invalid_recovery_code'
  | 'rate_limited'
  | 'not_signed_in'
  | 'network'
  | 'signup_disabled'
  | 'unknown'

export class AuthError extends Error {
  constructor(
    public code: AuthErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'AuthError'
  }
}

export interface AuthBackend {
  signUp(email: string, password: string): Promise<{ needsEmailConfirmation: boolean }>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  getSession(): Promise<AuthSession | null>
  /** Both verified and unverified TOTP factors for the signed-in user. */
  listTotpFactors(): Promise<TotpFactor[]>
  enrollTotp(friendlyName: string): Promise<TotpEnrolment>
  /** Challenge + verify. On success the session is upgraded to aal2. */
  verifyTotp(factorId: string, code: string): Promise<void>
  unenrollFactor(factorId: string): Promise<void>
  /** Stores hashes of freshly generated recovery codes. Needs aal2. */
  replaceRecoveryCodes(hashes: string[]): Promise<void>
  /** Spends a recovery code: removes all TOTP factors so a new one can be enrolled. */
  redeemRecoveryCode(code: string): Promise<void>
  remainingRecoveryCodes(): Promise<number>
  /**
   * Signed out: emails a link that lets the owner of the address set a new
   * password. Opening it signs in at aal1, so two-factor still follows.
   * Supabase's default "Reset password" email works as it is (V2.6.1).
   */
  sendPasswordResetLink(email: string): Promise<void>
  /**
   * Once per page load: whether the app was opened from a reset link.
   * `ok: false` means the link was used already or has expired.
   */
  takeResetLink(): { ok: true } | { ok: false; message: string } | null
  /** Signed in: emails a 6-digit code that confirms a password change. */
  sendReauthenticationCode(): Promise<void>
  /** Sets a new password. `code` is the emailed confirmation code, when one was asked for. */
  updatePassword(password: string, code?: string): Promise<void>
  /**
   * Signed out: spends a code from an admin. An invitation makes the account
   * with this password; a reset sets the password on the one there is.
   * Missing where there are no invitations, as in the demo.
   */
  acceptCode?(email: string, code: string, password: string): Promise<void>
  /** Stores the profile picture on the account. */
  setAvatar(avatar: { animal: string; colour: string }): Promise<void>
  /** Demo mode only: the last email the fake server "sent", so the demo can show it. */
  demoInbox?(): string | null
  /** Demo mode only: "clicks" the link in the last reset email. */
  demoOpenResetLink?(): Promise<void>
  /** Called after any change to the session. Returns an unsubscribe function. */
  onChange(listener: () => void): () => void
}
