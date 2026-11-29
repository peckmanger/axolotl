import { useSyncExternalStore } from 'react'

// How numbers are written and read.
//
// A thousands separator makes a master mix of 1,200 µL readable at a glance,
// but which separator is right depends on where you learned to write numbers.
// One setting drives both directions: what the app prints, and how it reads
// what you type. It is a per-device preference, so it stays in localStorage.

export type NumberFormat = 'comma' | 'dot' | 'plain'

export const NUMBER_FORMATS: { id: NumberFormat; label: string; example: string }[] = [
  { id: 'comma', label: 'Comma groups', example: '1,000.5' },
  { id: 'dot', label: 'Dot groups', example: '1.000,5' },
  { id: 'plain', label: 'No grouping', example: '1000.5' },
]

const SEPARATORS: Record<NumberFormat, { group: string; decimal: string }> = {
  comma: { group: ',', decimal: '.' },
  dot: { group: '.', decimal: ',' },
  plain: { group: '', decimal: '.' },
}

const KEY = 'axolotl:number-format'
const listeners = new Set<() => void>()
let cache: NumberFormat | null = null

export function numberFormat(): NumberFormat {
  if (cache) return cache
  try {
    const v = localStorage.getItem(KEY)
    cache = v === 'comma' || v === 'dot' || v === 'plain' ? v : 'comma'
  } catch {
    cache = 'comma'
  }
  return cache
}

export function setNumberFormat(f: NumberFormat) {
  cache = f
  try {
    localStorage.setItem(KEY, f)
  } catch {
    // private window: the choice still holds for this session
  }
  for (const fn of listeners) fn()
}

export function useNumberFormat(): NumberFormat {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => numberFormat(),
    () => 'comma' as NumberFormat,
  )
}

/**
 * Writes a plain "1234.5" the chosen way. The input is always a machine
 * number string, with a dot for the decimal point and no grouping.
 */
export function group(plain: string, format: NumberFormat = numberFormat()): string {
  const sep = SEPARATORS[format]
  const sign = plain.startsWith('-') ? '-' : ''
  const [whole, fraction] = plain.replace('-', '').split('.')
  const grouped = sep.group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep.group) : whole
  return sign + grouped + (fraction ? sep.decimal + fraction : '')
}

/**
 * Reads what a person typed, in any of the three styles, because nobody
 * switches the setting before typing. The rules, in order:
 *
 *   both separators present  the last one is the decimal point
 *   one separator, used once, with exactly three digits after it, and it is
 *     the grouping character of the chosen format   it groups
 *   otherwise                it is the decimal point
 *
 * So "1.000" is one thousand with dot groups and one point zero with comma
 * groups, which is exactly what each person means by it. NaN when empty or
 * not a number.
 */
export function parseNumber(text: unknown, format: NumberFormat = numberFormat()): number {
  if (typeof text === 'number') return text
  if (typeof text !== 'string') return NaN
  const t = text.trim().replace(/\s| |'/g, '')
  if (t === '') return NaN
  const lastComma = t.lastIndexOf(',')
  const lastDot = t.lastIndexOf('.')

  let cleaned: string
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.'
    cleaned = t.split(decimal === ',' ? '.' : ',').join('')
    cleaned = cleaned.replace(decimal, '.')
  } else {
    const sep = lastComma >= 0 ? ',' : lastDot >= 0 ? '.' : ''
    if (!sep) cleaned = t
    else {
      const parts = t.split(sep)
      const groups = parts.length > 2 || (parts.length === 2 && /^\d{3}$/.test(parts[1]) && sep === SEPARATORS[format].group)
      cleaned = groups ? parts.join('') : parts.join('.')
    }
  }
  return cleaned === '' || !/^-?\d*\.?\d*$/.test(cleaned) ? Number(cleaned) : Number(cleaned)
}

/** A number for display, to at most `digits` decimals, written the chosen way. */
export function show(x: number, digits = 2, format: NumberFormat = numberFormat()): string {
  if (!Number.isFinite(x)) return '—'
  return group(String(Number(x.toFixed(digits))), format)
}
