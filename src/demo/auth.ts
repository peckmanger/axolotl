import type { AuthBackend, AuthSession, TotpFactor } from '../auth/backend'
import { defaultAvatar } from '../domain/avatars'

// The demo site is already signed in (V2.7.0): there is no account to make,
// no password and no authenticator. Everything that would change the account
// does nothing, because the demo changes nothing.

const USER_ID = 'demo-user-0000'
const FACTOR: TotpFactor = { id: 'demo-factor', friendlyName: 'Authenticator', status: 'verified' }

export function createDemoAuthBackend(email = 'demo@axolotl.app'): AuthBackend {
  const session: AuthSession = { userId: USER_ID, email, aal: 'aal2', avatar: defaultAvatar(USER_ID) }
  const nothing = async () => undefined
  return {
    async signUp() {
      return { needsEmailConfirmation: false }
    },
    signIn: nothing,
    signOut: nothing,
    async getSession() {
      return session
    },
    async listTotpFactors() {
      return [FACTOR]
    },
    async enrollTotp() {
      return { factorId: FACTOR.id, uri: '', secret: '' }
    },
    verifyTotp: nothing,
    unenrollFactor: nothing,
    replaceRecoveryCodes: nothing,
    redeemRecoveryCode: nothing,
    async remainingRecoveryCodes() {
      return 0
    },
    sendPasswordResetLink: nothing,
    takeResetLink: () => null,
    sendReauthenticationCode: nothing,
    updatePassword: nothing,
    setAvatar: nothing,
    onChange: () => () => undefined,
  }
}
