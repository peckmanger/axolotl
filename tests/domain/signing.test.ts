import { addCorrection, sign, signedChangeRefusal, SignedRecordError, type Signature } from '../../src/domain/signing'

// A signed experiment is never changed quietly: only corrections are added.

const draft: Signature & Record<string, unknown> = {
  id: 'x1',
  name: 'Sorbitol sync',
  results: 'Worked.',
  status: 'done',
  settings: {},
  signed_at: null,
  signed_by: null,
  corrections: [],
}

describe('signing', () => {
  it('signs once, with who and when', () => {
    const s = sign(draft, 'paul@lab.org', new Date('2026-12-04T10:00:00Z'))
    expect(s).toMatchObject({
      signed_at: '2026-12-04T10:00:00.000Z',
      signed_by: 'paul@lab.org',
      corrections: [],
    })
    expect(() => sign(s, 'paul@lab.org')).toThrow(SignedRecordError)
  })

  it('an unsigned record can change freely', () => {
    expect(signedChangeRefusal(draft, { ...draft, results: 'Changed' })).toBeNull()
  })

  it('a signed record refuses any edit, a deletion, or losing its signature', () => {
    const s = sign(draft, 'paul@lab.org')
    expect(signedChangeRefusal(s, { ...s, results: 'Changed' })).toMatch(/signed/)
    expect(signedChangeRefusal(s, { ...s, deleted_at: new Date().toISOString() })).toMatch(/signed/)
    expect(signedChangeRefusal(s, { ...s, signed_at: null })).toMatch(/signed/)
    // Server columns and missing-versus-null do not count as changes.
    expect(signedChangeRefusal(s, { ...s, updated_at: 'x', deleted_at: null })).toBeNull()
  })

  it('a correction is appended with time, author and reason; the original stays', () => {
    const s = sign(draft, 'paul@lab.org')
    const c = addCorrection(
      s,
      {
        author: 'paul@lab.org',
        reason: 'Typo in the dose',
        text: '10 µM, not 100 µM',
      },
      new Date('2026-12-05T09:00:00Z'),
    )
    expect(c.results).toBe('Worked.')
    expect(c.corrections).toHaveLength(1)
    expect(c.corrections![0]).toMatchObject({
      at: '2026-12-05T09:00:00.000Z',
      author: 'paul@lab.org',
      reason: 'Typo in the dose',
    })
    expect(signedChangeRefusal(s, c)).toBeNull()
    expect(() => addCorrection(s, { author: 'paul@lab.org', reason: ' ', text: 'x' })).toThrow(/why/)
  })

  it('earlier corrections can never be changed or removed', () => {
    const s = sign(draft, 'paul@lab.org')
    const c = addCorrection(s, { author: 'a', reason: 'r', text: 't' })
    expect(signedChangeRefusal(c, { ...c, corrections: [] })).toMatch(/only be added/)
    expect(
      signedChangeRefusal(c, {
        ...c,
        corrections: [{ ...c.corrections![0], text: 'edited' }],
      }),
    ).toMatch(/only be added/)
    expect(
      signedChangeRefusal(c, {
        ...c,
        corrections: [...c.corrections!, { id: 'z', at: 'now', author: 'a', reason: '', text: 't' }],
      }),
    ).toMatch(/reason/)
  })
})
