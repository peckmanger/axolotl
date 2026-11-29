import {
  generateRecoveryCodes,
  hashRecoveryCode,
  isWellFormedRecoveryCode,
  normaliseRecoveryCode,
  redeemRecoveryCode,
  type RecoveryStore,
} from '../../supabase/functions/_shared/recovery'

describe('recovery codes', () => {
  it('generates 10 distinct, well-formed codes', () => {
    const codes = generateRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    for (const c of codes) {
      expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/)
      expect(isWellFormedRecoveryCode(c)).toBe(true)
    }
  })

  it('accepts sloppy typing: case, spaces, and look-alike letters', async () => {
    expect(normaliseRecoveryCode(' ab0c1-defgh ')).toBe('AB0C1DEFGH')
    expect(normaliseRecoveryCode('abOcI-defgL')).toBe('AB0C1DEFG1')
    expect(await hashRecoveryCode('AB0C1-DEFGH')).toBe(await hashRecoveryCode('ab0c1 defgh'))
  })

  it('rejects malformed codes without touching the store', async () => {
    const store = fakeStore([])
    expect(await redeemRecoveryCode(store, 'u1', '123')).toEqual({ ok: false, error: 'malformed' })
    expect(store.consumed).toEqual([])
  })

  it('hashes are hex SHA-256 and never contain the code', async () => {
    const h = await hashRecoveryCode('ABCDE-FGH12')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(h).not.toContain('ABCDE')
  })

  it('redeeming removes every TOTP factor and a code works only once', async () => {
    const [code, other] = generateRecoveryCodes(2)
    const store = fakeStore([await hashRecoveryCode(code), await hashRecoveryCode(other)])
    const first = await redeemRecoveryCode(store, 'u1', code)
    expect(first).toEqual({ ok: true, removedFactors: 2, remainingCodes: 1 })
    expect(store.factors).toEqual([])
    expect(await redeemRecoveryCode(store, 'u1', code)).toEqual({ ok: false, error: 'invalid' })
  })

  it('an unknown code does not remove factors', async () => {
    const store = fakeStore([await hashRecoveryCode('AAAAA-BBBBB')])
    expect(await redeemRecoveryCode(store, 'u1', 'CCCCC-DDDDD')).toEqual({ ok: false, error: 'invalid' })
    expect(store.factors).toHaveLength(2)
  })
})

function fakeStore(hashes: string[]) {
  const codes = hashes.map((h) => ({ h, used: false }))
  const store: RecoveryStore & { factors: string[]; consumed: string[] } = {
    factors: ['f1', 'f2'],
    consumed: [],
    async consume(_u: string, hash: string) {
      store.consumed.push(hash)
      const c = codes.find((x) => x.h === hash && !x.used)
      if (!c) return false
      c.used = true
      return true
    },
    async remaining() {
      return codes.filter((c) => !c.used).length
    },
    async listTotpFactorIds() {
      return [...store.factors]
    },
    async deleteFactor(_u: string, id: string) {
      store.factors = store.factors.filter((f) => f !== id)
    },
  }
  return store
}
