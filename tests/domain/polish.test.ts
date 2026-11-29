import { group, parseNumber, show } from '../../src/lib/numbers'
import { duplicateProtocol, newProtocol } from '../../src/domain/protocols'
import { newModule, type TextModule } from '../../src/domain/modules'

// Step 4: the number format setting, and duplicating a protocol.

describe('number formats', () => {
  it('writes a number the way the setting says', () => {
    expect(group('1234.5', 'comma')).toBe('1,234.5')
    expect(group('1234.5', 'dot')).toBe('1.234,5')
    expect(group('1234.5', 'plain')).toBe('1234.5')
    expect(group('-1234567', 'comma')).toBe('-1,234,567')
    expect(group('0.001', 'dot')).toBe('0,001')
  })

  it('reads a number typed in any of the three styles', () => {
    // Unambiguous: both separators, so the last one is the decimal point.
    for (const f of ['comma', 'dot', 'plain'] as const) {
      expect(parseNumber('1,234.5', f)).toBe(1234.5)
      expect(parseNumber('1.234,5', f)).toBe(1234.5)
      expect(parseNumber('1 234 567.5', f)).toBe(1234567.5)
    }
  })

  it('reads a single separator as the person who set it would mean it', () => {
    // "1.000" is a thousand to someone using dot groups, and one to everyone else.
    expect(parseNumber('1.000', 'dot')).toBe(1000)
    expect(parseNumber('1.000', 'comma')).toBe(1)
    expect(parseNumber('1,000', 'comma')).toBe(1000)
    expect(parseNumber('1,000', 'dot')).toBe(1)
    // Two digits after it is never a group, whatever the setting.
    expect(parseNumber('1,5', 'comma')).toBe(1.5)
    expect(parseNumber('1.5', 'dot')).toBe(1.5)
    // Repeated separators are always groups.
    expect(parseNumber('1.000.000', 'comma')).toBe(1000000)
  })

  it('has nothing to say about an empty box', () => {
    expect(parseNumber('')).toBeNaN()
    expect(parseNumber('   ')).toBeNaN()
    expect(parseNumber('abc')).toBeNaN()
    expect(show(NaN)).toBe('—')
  })
})

describe('duplicating a protocol', () => {
  const original = () => ({
    ...newProtocol('Sorbitol sync', 'Malaria'),
    version_no: 3,
    locked: true,
    tags: ['culture'],
    modules: [{ ...(newModule('text') as TextModule), body: 'Pre-warm the sorbitol.' }],
  })

  it('starts a separate protocol at v1, unlocked, with the content copied', () => {
    const from = original()
    const copy = duplicateProtocol(from)
    expect(copy.name).toBe('Sorbitol sync (copy)')
    expect(copy.version_no).toBe(1)
    expect(copy.locked).toBe(false)
    expect(copy.folder).toBe('Malaria')
    expect(copy.tags).toEqual(['culture'])
    expect((copy.modules[0] as TextModule).body).toBe('Pre-warm the sorbitol.')
  })

  it('shares nothing with the original: not the template, not the module ids', () => {
    const from = original()
    const copy = duplicateProtocol(from, 'Longer digest')
    expect(copy.name).toBe('Longer digest')
    expect(copy.template_id).not.toBe(from.template_id)
    expect(copy.id).not.toBe(from.id)
    expect(copy.modules[0].id).not.toBe(from.modules[0].id)
    // Editing the copy leaves the original alone.
    ;(copy.modules[0] as TextModule).body = 'changed'
    expect((from.modules[0] as TextModule).body).toBe('Pre-warm the sorbitol.')
  })

  it('falls back to "(copy)" when the name given is blank', () => {
    expect(duplicateProtocol(original(), '   ').name).toBe('Sorbitol sync (copy)')
  })
})
