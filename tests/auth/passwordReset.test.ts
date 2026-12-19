import { AuthFlow } from '../../src/auth/authFlow'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import { defaultAvatar, inkOn, validAvatar, ANIMALS } from '../../src/domain/avatars'

// V2.6.0: a password reset by emailed code (then two-factor, then the new
// password), a change confirmed by code, and the profile picture.

const EMAIL = 'paul@example.org'
const OLD = 'correct horse 42 battery'
const NEW = 'stapled pigeon 7 lantern'

async function enrolled() {
  let now = Date.parse('2026-12-19T09:00:00Z')
  const backend = new MemoryAuthBackend({ now: () => now })
  const flow = new AuthFlow(backend)
  await flow.signUp(EMAIL, OLD)
  const e = await flow.startEnrolment()
  await flow.finishEnrolment(e.factorId, backend.codeFor(e.factorId))
  await flow.signOut()
  return { backend, flow, factorId: e.factorId, later: (s: number) => (now += s * 1000) }
}
const mailed = (b: MemoryAuthBackend) => /(\d{6})$/.exec(b.demoInbox() ?? '')![1]

describe('forgot password', () => {
  it('needs the emailed code and then two-factor before the new password is set', async () => {
    const { backend, flow, factorId, later } = await enrolled()
    await flow.requestPasswordReset(EMAIL)
    await expect(flow.resetPassword(EMAIL, '000000', NEW)).rejects.toMatchObject({ code: 'invalid_code' })
    const state = await flow.resetPassword(EMAIL, mailed(backend), NEW)
    expect(state.status).toBe('challenge_mfa')
    // Not yet: the code alone does not change the password.
    await flow.signOut()
    await expect(flow.signIn(EMAIL, NEW)).rejects.toMatchObject({ code: 'invalid_credentials' })

    await flow.requestPasswordReset(EMAIL)
    await flow.resetPassword(EMAIL, mailed(backend), NEW)
    later(31)
    expect((await flow.verify(factorId, backend.codeFor(factorId))).status).toBe('ready')
    expect(flow.takePasswordNotice()).toMatchObject({ ok: true })
    await flow.signOut()
    expect((await flow.signIn(EMAIL, NEW)).status).toBe('challenge_mfa')
  })

  it('says the same for an address with no account, and a code works once', async () => {
    const { backend, flow } = await enrolled()
    backend.inbox = null
    await flow.requestPasswordReset('nobody@example.org')
    expect(backend.demoInbox()).toBeNull()
    await flow.requestPasswordReset(EMAIL)
    const c = mailed(backend)
    await flow.resetPassword(EMAIL, c, NEW)
    await flow.signOut()
    await expect(flow.resetPassword(EMAIL, c, NEW)).rejects.toMatchObject({ code: 'invalid_code' })
  })
})

describe('change password', () => {
  it('is confirmed with a code emailed to the account', async () => {
    const { backend, flow, factorId, later } = await enrolled()
    await flow.signIn(EMAIL, OLD)
    later(31)
    await flow.verify(factorId, backend.codeFor(factorId))
    await flow.requestPasswordChangeCode()
    await expect(flow.changePassword('123', NEW)).rejects.toMatchObject({ code: 'invalid_code' })
    await expect(flow.changePassword(mailed(backend), 'short')).rejects.toMatchObject({ code: 'weak_password' })
    await flow.changePassword(mailed(backend), NEW)
    await flow.signOut()
    await expect(flow.signIn(EMAIL, OLD)).rejects.toMatchObject({ code: 'invalid_credentials' })
    expect((await flow.signIn(EMAIL, NEW)).status).toBe('challenge_mfa')
  })
})

describe('profile picture', () => {
  it('gives everyone a random animal and colour that stays the same for them', () => {
    const a = defaultAvatar('user-1')
    expect(defaultAvatar('user-1')).toEqual(a)
    expect(validAvatar(a)).toBe(true)
    const animals = new Set(Array.from({ length: 200 }, (_, i) => defaultAvatar(`u${i}`).animal))
    expect(animals.size).toBe(ANIMALS.length)
    expect(validAvatar({ animal: 'unicorn', colour: '#ffffff' })).toBe(false)
    expect([inkOn('#ffffff'), inkOn('#0b0b0b')]).toEqual(['#0b0b0b', '#ffffff'])
  })

  it('is stored on the account', async () => {
    const { backend, flow, factorId, later } = await enrolled()
    await flow.signIn(EMAIL, OLD)
    later(31)
    await flow.verify(factorId, backend.codeFor(factorId))
    await backend.setAvatar({ animal: 'capybara', colour: '#ff5000' })
    expect((await backend.getSession())!.avatar).toEqual({ animal: 'capybara', colour: '#ff5000' })
  })
})
