import { AuthFlow } from '../../src/auth/authFlow'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import { readResetLink } from '../../src/auth/supabaseBackend'
import { defaultAvatar, inkOn, validAvatar, ANIMALS } from '../../src/domain/avatars'

// V2.6.1: a password reset by emailed link (then two-factor, then the new
// password); V2.6.0: a change confirmed by code, and the profile picture.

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
  it('signs in from the emailed link, asks for two-factor, then for the new password', async () => {
    const { backend, flow, factorId, later } = await enrolled()
    await flow.requestPasswordReset(EMAIL)
    expect(backend.demoInbox()).toMatch(/link/)
    await backend.demoOpenResetLink()
    expect((await flow.state()).status).toBe('challenge_mfa')
    later(31)
    expect((await flow.verify(factorId, backend.codeFor(factorId))).status).toBe('set_password')
    // Still set_password until a password is chosen, even on a fresh look.
    expect((await flow.state()).status).toBe('set_password')
    await expect(flow.setNewPassword('short')).rejects.toMatchObject({ code: 'weak_password' })
    expect((await flow.setNewPassword(NEW)).status).toBe('ready')
    expect(flow.takePasswordNotice()).toMatchObject({ ok: true })
    await flow.signOut()
    await expect(flow.signIn(EMAIL, OLD)).rejects.toMatchObject({ code: 'invalid_credentials' })
    expect((await flow.signIn(EMAIL, NEW)).status).toBe('challenge_mfa')
  })

  it('can keep the old password, and signing out forgets the reset', async () => {
    const { backend, flow, factorId, later } = await enrolled()
    await flow.requestPasswordReset(EMAIL)
    await backend.demoOpenResetLink()
    await flow.state()
    await flow.signOut()
    expect((await flow.signIn(EMAIL, OLD)).status).toBe('challenge_mfa')
    later(31)
    expect((await flow.verify(factorId, backend.codeFor(factorId))).status).toBe('ready')

    await flow.signOut()
    await flow.requestPasswordReset(EMAIL)
    await backend.demoOpenResetLink()
    later(31)
    expect((await flow.verify(factorId, backend.codeFor(factorId))).status).toBe('set_password')
    expect((await flow.keepOldPassword()).status).toBe('ready')
  })

  it('says the same for an address with no account, and a link works once', async () => {
    const { backend, flow } = await enrolled()
    backend.inbox = null
    await flow.requestPasswordReset('nobody@example.org')
    expect(backend.demoInbox()).toBeNull()
    await flow.requestPasswordReset(EMAIL)
    await backend.demoOpenResetLink()
    await flow.state()
    await flow.signOut()
    await backend.demoOpenResetLink()
    expect((await flow.state()).status).toBe('signed_out')
    expect(flow.takeLinkProblem()).toMatch(/used already or has expired/)
  })
})

describe('reset link in the address bar', () => {
  it('reads a Supabase recovery redirect and a spent link', () => {
    expect(readResetLink({ hash: '#access_token=abc&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery', search: '' })).toEqual({ ok: true })
    expect(readResetLink({ hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', search: '' })).toMatchObject({ ok: false })
    expect(readResetLink({ hash: '', search: '?view=today' })).toBeNull()
    expect(readResetLink({ hash: '#access_token=abc&type=signup', search: '' })).toBeNull()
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

describe('animal pictures', () => {
  it('every animal is drawn, measured, and centred on the disc', async () => {
    const { MOTIFS, BOX, fitMotif } = await import('../../src/account/Avatar')
    for (const a of ANIMALS) {
      expect(MOTIFS[a.id]).toBeTruthy()
      const [x, y, w, h] = BOX[a.id]
      const m = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(fitMotif(a.id).transform)!
      const [tx, ty, s] = m.slice(1).map(Number)
      expect(tx + s * (x + w / 2)).toBeCloseTo(12, 1)
      expect(ty + s * (y + h / 2)).toBeCloseTo(12, 1)
      expect(Math.hypot(w, h) * s).toBeLessThanOrEqual(19.01)
    }
  })
})
