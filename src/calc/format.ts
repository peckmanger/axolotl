// Number formatting for calculators: significant figures, never fixed
// decimals, so 0.3 µg in 30 mL shows as 0.001 %, not 0.00 %.
//
// Units are written the way they are read at the bench: L, mL, µL, nL.
// Never "ML" for microlitres — the app used to uppercase labels, which turns
// "µ" into a capital Mu that looks exactly like an M.

/** Thousands separators, so a master mix reads 1,200 µL rather than 1200. */
const group = (s: string) => {
  const [a, b] = s.split('.')
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? `.${b}` : '')
}

export function sig(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '—'
  if (x === 0) return '0'
  const abs = Math.abs(x)
  if (abs >= 1e9 || abs < 1e-4) return x.toExponential(digits - 1).replace('e', '×10^').replace('+', '')
  // toPrecision rounds to significant figures; Number() drops trailing zeros.
  const rounded = Number(x.toPrecision(Math.max(digits, Math.floor(Math.log10(abs)) + 1)))
  return group(String(rounded))
}

type Scale = { unit: string; factor: number }[]

const VOLUME: Scale = [
  { unit: 'L', factor: 1 },
  { unit: 'mL', factor: 1e-3 },
  { unit: 'µL', factor: 1e-6 },
  { unit: 'nL', factor: 1e-9 },
]
const MASS_SCALE: Scale = [
  { unit: 'kg', factor: 1e3 },
  { unit: 'g', factor: 1 },
  { unit: 'mg', factor: 1e-3 },
  { unit: 'µg', factor: 1e-6 },
  { unit: 'ng', factor: 1e-9 },
]
const MOLAR_SCALE: Scale = [
  { unit: 'M', factor: 1 },
  { unit: 'mM', factor: 1e-3 },
  { unit: 'µM', factor: 1e-6 },
  { unit: 'nM', factor: 1e-9 },
  { unit: 'pM', factor: 1e-12 },
]

function auto(x: number, scale: Scale, digits: number) {
  if (!Number.isFinite(x)) return '—'
  if (x === 0) return `0 ${scale[scale.length - 2].unit}`
  const s = scale.find((u) => Math.abs(x) >= u.factor * 0.9995) ?? scale[scale.length - 1]
  return `${sig(x / s.factor, digits)} ${s.unit}`
}

/**
 * One unit for a whole column of numbers: the one that keeps the largest of
 * them at or above 1, so a table reads 1,200 µL / 0.5 µL rather than 1.2 mL
 * next to 5×10^-4 mL.
 */
export const SCALES = { volume: VOLUME, mass: MASS_SCALE, molar: MOLAR_SCALE }

export function pickUnit(values: number[], scale: Scale = VOLUME) {
  const big = Math.max(...values.filter((x) => Number.isFinite(x) && x !== 0).map(Math.abs), 0)
  const u = big === 0 ? scale[scale.length - 2] : (scale.find((s) => big >= s.factor * 0.9995) ?? scale[scale.length - 1])
  return { unit: u.unit, factor: u.factor, show: (x: number) => qty(x / u.factor) }
}

/** Litres → "250 µL", "1.5 mL". */
export const vol = (litres: number, digits = 3) => auto(litres, VOLUME, digits)
/** Grams → "1.2 mg". */
export const mass = (grams: number, digits = 3) => auto(grams, MASS_SCALE, digits)
/** Molar → "50 mM". */
export const molar = (m: number, digits = 3) => auto(m, MOLAR_SCALE, digits)
/**
 * Microlitres for pipetting tables: "18.75", "2.5", "0.125". Below 1 µL the
 * third significant figure still matters; above it two decimals is already
 * finer than any pipette.
 */
export const ul = (microlitres: number) => qty(microlitres)

/** A volume as you would dial it: 3 significant figures below 1, 2 decimals above. */
export function qty(x: number): string {
  if (!Number.isFinite(x)) return '—'
  if (Math.abs(x) < 1) return sig(x, 3)
  return group(String(Number(x.toFixed(2))))
}

/** Seconds → "03:00", the way a cycler shows it. */
export const mmss = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Parses user input: accepts "1,5" and "1.5", ignores spaces. NaN when empty or not a number. */
export function num(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v !== 'string') return NaN
  const t = v.trim().replace(/\s/g, '')
  // "1,234.5" is a grouped number; "1,5" is a decimal comma.
  const cleaned = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.')
  return cleaned === '' ? NaN : Number(cleaned)
}
