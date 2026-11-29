// Number formatting for calculators: significant figures, never fixed
// decimals, so 0.3 µg in 30 ml shows as 0.001 %, not 0.00 %.

export function sig(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '—'
  if (x === 0) return '0'
  const abs = Math.abs(x)
  if (abs >= 1e6 || abs < 1e-4) return x.toExponential(digits - 1).replace('e', '×10^').replace('+', '')
  // toPrecision rounds to significant figures; Number() drops trailing zeros.
  return String(Number(x.toPrecision(digits)))
}

type Scale = { unit: string; factor: number }[]

const VOLUME: Scale = [
  { unit: 'l', factor: 1 },
  { unit: 'ml', factor: 1e-3 },
  { unit: 'µl', factor: 1e-6 },
  { unit: 'nl', factor: 1e-9 },
]
const MASS: Scale = [
  { unit: 'kg', factor: 1e3 },
  { unit: 'g', factor: 1 },
  { unit: 'mg', factor: 1e-3 },
  { unit: 'µg', factor: 1e-6 },
  { unit: 'ng', factor: 1e-9 },
]
const MOLAR: Scale = [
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

/** Litres → "250 µl", "1.5 ml". */
export const vol = (litres: number, digits = 3) => auto(litres, VOLUME, digits)
/** Grams → "1.2 mg". */
export const mass = (grams: number, digits = 3) => auto(grams, MASS, digits)
/** Molar → "50 mM". */
export const molar = (m: number, digits = 3) => auto(m, MOLAR, digits)
/** Microlitres for pipetting tables: "12.5", "0.25". */
export const ul = (microlitres: number) => sig(microlitres, 3)

/** Parses user input: accepts "1,5" and "1.5", ignores spaces. NaN when empty or not a number. */
export function num(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v !== 'string') return NaN
  const t = v.trim().replace(',', '.').replace(/\s/g, '')
  return t === '' ? NaN : Number(t)
}
