// The ladder database: size standards for agarose gels and protein blots.
//
// The common NEB, Thermo and Bio-Rad ladders are built in, with the band
// sizes from the suppliers' datasheets (largest first). Your own ladders are
// kept on this device beside them, the way polymerases are, and can be
// edited; the built-in ones cannot, so a typo never spreads to every gel.
//
// Sizes are in bp for DNA ladders and kDa for protein ones. Bands printed
// bold on a datasheet (the reference bands) are listed in `bold`.

export type LadderKind = 'dna' | 'protein'

export interface Ladder {
  id: string
  name: string
  supplier: string
  kind: LadderKind
  /** Band sizes, largest first: bp for DNA, kDa for protein. */
  bands: number[]
  /** Reference bands that run brighter, for drawing them heavier. */
  bold?: number[]
  builtin?: boolean
}

export const BUILTIN_LADDERS: Ladder[] = [
  { id: 'neb-1kb', name: '1 kb DNA Ladder', supplier: 'NEB N3232', kind: 'dna', bands: [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500], bold: [3000] },
  { id: 'neb-1kb-plus', name: '1 kb Plus DNA Ladder', supplier: 'NEB N3200', kind: 'dna', bands: [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100], bold: [3000, 1000, 500] },
  { id: 'neb-100bp', name: '100 bp DNA Ladder', supplier: 'NEB N3231', kind: 'dna', bands: [1517, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100], bold: [1000, 500] },
  { id: 'neb-50bp', name: '50 bp DNA Ladder', supplier: 'NEB N3236', kind: 'dna', bands: [1350, 916, 766, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200, 150, 100, 50], bold: [350] },
  { id: 'thermo-1kb', name: 'GeneRuler 1 kb', supplier: 'Thermo SM0311', kind: 'dna', bands: [10000, 8000, 6000, 5000, 4000, 3500, 3000, 2500, 2000, 1500, 1000, 750, 500, 250], bold: [6000, 3000, 1000] },
  { id: 'thermo-1kb-plus', name: 'GeneRuler 1 kb Plus', supplier: 'Thermo SM1331', kind: 'dna', bands: [20000, 10000, 7000, 5000, 4000, 3000, 2000, 1500, 1000, 700, 500, 400, 300, 200, 75], bold: [5000, 1500, 500] },
  { id: 'thermo-100bp-plus', name: 'GeneRuler 100 bp Plus', supplier: 'Thermo SM0321', kind: 'dna', bands: [3000, 2000, 1500, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100], bold: [1000, 500] },
  { id: 'thermo-50bp', name: 'GeneRuler 50 bp', supplier: 'Thermo SM0371', kind: 'dna', bands: [1000, 900, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100, 50], bold: [500, 250] },
  { id: 'pageruler-prestained', name: 'PageRuler Prestained', supplier: 'Thermo 26616', kind: 'protein', bands: [180, 130, 100, 70, 55, 40, 35, 25, 15, 10], bold: [70] },
  { id: 'pageruler-plus', name: 'PageRuler Plus Prestained', supplier: 'Thermo 26619', kind: 'protein', bands: [250, 130, 100, 70, 55, 35, 25, 15, 10], bold: [70, 25] },
  { id: 'pageruler-unstained', name: 'PageRuler Unstained', supplier: 'Thermo 26614', kind: 'protein', bands: [200, 150, 120, 100, 85, 70, 60, 50, 40, 30, 25, 20, 15, 10], bold: [50] },
  { id: 'precision-dual', name: 'Precision Plus Dual Color', supplier: 'Bio-Rad 1610374', kind: 'protein', bands: [250, 150, 100, 75, 50, 37, 25, 20, 15, 10], bold: [75, 25] },
  { id: 'precision-blue', name: 'Precision Plus All Blue', supplier: 'Bio-Rad 1610373', kind: 'protein', bands: [250, 150, 100, 75, 50, 37, 25, 20, 15, 10], bold: [75, 25] },
  { id: 'neb-color-broad', name: 'Color Prestained Protein Standard, Broad', supplier: 'NEB P7719', kind: 'protein', bands: [245, 190, 135, 100, 80, 58, 46, 32, 25, 22, 17, 11], bold: [80] },
].map((l) => ({ ...l, kind: l.kind as LadderKind, builtin: true }))

const KEY = 'axolotl:ladders'

function storage(): globalThis.Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Your own ladders (built-in ones are never stored). */
export function customLadders(): Ladder[] {
  try {
    const raw = JSON.parse(storage()?.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((l): l is Ladder => !!l && typeof l === 'object' && typeof (l as Ladder).id === 'string' && Array.isArray((l as Ladder).bands))
      .map((l) => ({ ...l, builtin: false, bands: sortBands(l.bands) }))
  } catch {
    return []
  }
}

export function saveCustomLadders(list: Ladder[]) {
  try {
    storage()?.setItem(KEY, JSON.stringify(list.filter((l) => !l.builtin).map(({ builtin: _b, ...l }) => l)))
    window.dispatchEvent(new Event('axolotl-ladders'))
  } catch {
    // private window or full storage: the ladder lives until reload
  }
}

export function allLadders(): Ladder[] {
  return [...BUILTIN_LADDERS, ...customLadders()]
}

export const ladderById = (id: string | undefined | null): Ladder | undefined => (id ? allLadders().find((l) => l.id === id) : undefined)

/** Positive sizes, largest first, no repeats. */
export function sortBands(bands: number[]): number[] {
  return [...new Set(bands.filter((b) => Number.isFinite(b) && b > 0))].sort((a, b) => b - a)
}

/** "10 000, 8000 1.5k" → numbers. A trailing k means thousands (for DNA). */
export function parseBands(text: string): number[] {
  return sortBands(
    text
      .split(/[,;\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .map((t) => (t.endsWith('k') || t.endsWith('kb') ? Number(t.replace(/kb?$/, '')) * 1000 : Number(t.replace(/bp|kda$/, '')))),
  )
}

/** 1500 → "1.5 kb", 500 → "500 bp", 70 → "70 kDa". */
export function bandLabel(size: number, kind: LadderKind): string {
  if (kind === 'protein') return `${size} kDa`
  if (size >= 1000) return `${Number((size / 1000).toFixed(size % 100 ? 2 : 1))} kb`
  return `${size} bp`
}

/**
 * Where a band of `size` runs, as a fraction from the top of the gel (0) to
 * the bottom (1). Migration is close to linear in log(size), which is how
 * gels are read against a ladder; the ladder's own range fills 8–92 %.
 */
export function bandPosition(size: number, ladder: Pick<Ladder, 'bands'>): number {
  const max = Math.max(...ladder.bands)
  const min = Math.min(...ladder.bands)
  if (!(size > 0) || max === min) return 0.5
  const t = (Math.log(max) - Math.log(size)) / (Math.log(max) - Math.log(min))
  return 0.08 + Math.min(1.1, Math.max(-0.1, t)) * 0.84
}

/**
 * Every size in an "expected" text, in the order written ("1.2 kb + 4.1 kb",
 * "500, 1200 bp"). Text in brackets is a remark, not a band. A number without
 * a unit takes the unit of the next one that has it.
 */
export function parseSizes(text: string | undefined, kind: LadderKind): { size: number; text: string }[] {
  if (!text) return []
  const parts = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(\d),(\d{3})(?!\d|\s*k)/gi, '$1$2')
    .split(/\s*(?:\+|;|&|\/|,(?!\d)|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean)
  const withUnit = /([\d.,]*\d)\s*(kb|kda|bp|k)\b/i
  const out: { size: number; text: string }[] = []
  let unit = ''
  for (const p of parts.reverse()) {
    const m = withUnit.exec(p)
    if (m) unit = m[2]
    const size = m ? parseSize(m[0], kind) : /\d/.test(p) ? parseSize(`${/\d[\d.,]*/.exec(p)?.[0]} ${unit}`, kind) : null
    if (size) out.push({ size, text: p })
  }
  return out.reverse()
}

/** Reads a size someone typed next to a lane ("1.2 kb", "850 bp", "55 kDa", "3k"). */
export function parseSize(text: string | undefined, kind: LadderKind): number | null {
  if (!text) return null
  const m = /([\d.]+)\s*(kb|k|bp|kda)?/i.exec(text.replace(',', '.'))
  if (!m) return null
  const n = Number(m[1])
  if (!(n > 0)) return null
  const unit = (m[2] ?? '').toLowerCase()
  if (kind === 'dna' && (unit === 'kb' || unit === 'k')) return n * 1000
  return n
}
