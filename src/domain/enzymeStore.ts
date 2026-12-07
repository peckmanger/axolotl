// The restriction enzyme repository: the built-in bench set plus the ones you
// add yourself, in Settings → Restriction enzymes.
//
// Enzymes are kept on the device, like the ladders and the incubators: they
// are reference data, the same for every plasmid, and nothing in the lab book
// depends on them being synced. An enzyme you add with the name of a built-in
// one replaces it, so a site you disagree with can be corrected.
//
// Typing them in one by one is slow, so a list can be pasted in. Three ways
// of writing an enzyme are understood, which between them cover REBASE, NEB's
// site and a spreadsheet:
//
//   EcoRI  G^AATT_C        cuts marked in the site (^ top strand, _ bottom)
//   BsaI   GGTCTC(1/5)     NEB's notation for cutting outside the site
//   SapI,GCTCTTC,8,11      name, site, top cut, bottom cut

import { ENZYMES, type Enzyme } from './enzymes'

const KEY = 'axolotl:enzymes'
const EVENT = 'axolotl-enzymes'

export interface StoredEnzymes {
  /** Enzymes you added. A name that matches a built-in one replaces it. */
  custom: Enzyme[]
  /** Built-in names you hid, so the picker is not cluttered with what you do not own. */
  hidden: string[]
}

const EMPTY: StoredEnzymes = { custom: [], hidden: [] }

const SITE = /^[ACGTURYSWKMBDHVN]+$/

export function validEnzyme(e: Partial<Enzyme>): e is Enzyme {
  if (!e.name || !/^[A-Za-z][A-Za-z0-9.\-]{1,19}$/.test(e.name)) return false
  if (!e.site || !SITE.test(e.site.toUpperCase()) || e.site.length > 30) return false
  for (const cut of [e.top, e.bottom]) {
    if (typeof cut !== 'number' || !Number.isFinite(cut) || cut < -30 || cut > 60) return false
  }
  return true
}

/** Fills in the overhang note, the way the built-in table does. */
export const withGroup = (e: Enzyme): Enzyme => ({ ...e, group: e.top === e.bottom ? 'blunt' : e.top < e.bottom ? "5'" : "3'" })

function read(): StoredEnzymes {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object') return EMPTY
    const r = raw as Partial<StoredEnzymes>
    return {
      custom: (Array.isArray(r.custom) ? r.custom : [])
        .map((e) => ({ name: String(e?.name ?? ''), site: String(e?.site ?? '').toUpperCase(), top: Number(e?.top), bottom: Number(e?.bottom) }))
        .filter(validEnzyme)
        .map(withGroup),
      hidden: (Array.isArray(r.hidden) ? r.hidden : []).filter((n): n is string => typeof n === 'string'),
    }
  } catch {
    return EMPTY
  }
}

export const storedEnzymes = (): StoredEnzymes => read()

export function saveEnzymes(next: StoredEnzymes) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ custom: next.custom.filter(validEnzyme).map(withGroup), hidden: [...new Set(next.hidden)] }))
  } catch {
    // storage unavailable: the built-in set still works
  }
  try {
    window.dispatchEvent(new Event(EVENT))
  } catch {
    // not in a window (a test)
  }
}

export const ENZYMES_EVENT = EVENT

/**
 * Every enzyme on offer: the built-in set minus what you hid, with your own
 * added, in alphabetical order. A name you reuse wins over the built-in.
 */
export function allEnzymes(stored: StoredEnzymes = read()): Enzyme[] {
  const mine = new Map(stored.custom.map((e) => [e.name.toLowerCase(), withGroup(e)]))
  const hidden = new Set(stored.hidden.map((n) => n.toLowerCase()))
  const out: Enzyme[] = []
  for (const e of ENZYMES) {
    const name = e.name.toLowerCase()
    if (mine.has(name)) continue
    if (hidden.has(name)) continue
    out.push(e)
  }
  out.push(...mine.values())
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export const isBuiltIn = (name: string): boolean => ENZYMES.some((e) => e.name.toLowerCase() === name.toLowerCase())

// ------------------------------------------------------------------ importing a list

export interface ImportResult {
  enzymes: Enzyme[]
  /** Lines that could not be read, as they were written, for the message. */
  skipped: string[]
}

/**
 * One line of a pasted list. The name is the first word; what follows is the
 * site, written in any of the three ways above.
 */
export function parseEnzymeLine(line: string): Enzyme | null {
  const text = line.trim()
  if (!text || /^[#;>]/.test(text)) return null

  // name,site,top,bottom
  const csv = text.split(/\s*[,;\t]\s*/)
  if (csv.length >= 4 && SITE.test(csv[1]?.toUpperCase() ?? '')) {
    const e = { name: csv[0], site: csv[1].toUpperCase(), top: Number(csv[2]), bottom: Number(csv[3]) }
    return validEnzyme(e) ? withGroup(e) : null
  }

  const parts = csv.length > 1 ? [csv[0], csv.slice(1).join('')] : text.split(/\s+/)
  const name = (parts[0] ?? '').replace(/[:=]$/, '')
  const rest = parts.slice(1).join('').replace(/\s+/g, '')
  if (!name || !rest) return null

  // GGTCTC(1/5) and GGTCTC(-5/-1): cuts counted from the end of the site.
  const outside = /^([A-Za-z]+)\((-?\d+)\/(-?\d+)\)$/.exec(rest)
  if (outside) {
    const site = outside[1].toUpperCase()
    if (!SITE.test(site)) return null
    const e = { name, site, top: site.length + Number(outside[2]), bottom: site.length + Number(outside[3]) }
    return validEnzyme(e) ? withGroup(e) : null
  }

  // G^AATT_C, GAC^GT_C, or just G^AATTC.
  if (/[\^_]/.test(rest)) {
    const site = rest.replace(/[\^_]/g, '').toUpperCase()
    if (!SITE.test(site)) return null
    const top = rest.indexOf('^')
    const under = rest.indexOf('_')
    const topCut = top < 0 ? null : rest.slice(0, top).replace(/[\^_]/g, '').length
    const bottomCut = under < 0 ? null : rest.slice(0, under).replace(/[\^_]/g, '').length
    // With only the top cut marked, the bottom one is its mirror image, which
    // is where it sits for every palindromic site.
    const t = topCut ?? (bottomCut === null ? null : site.length - bottomCut)
    if (t === null) return null
    const b = bottomCut ?? site.length - t
    const e = { name, site, top: t, bottom: b }
    return validEnzyme(e) ? withGroup(e) : null
  }

  // A bare site: blunt in the middle is a guess, so this is not accepted.
  return null
}

/** A pasted list, line by line. */
export function parseEnzymeList(text: string): ImportResult {
  const enzymes: Enzyme[] = []
  const skipped: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    // Blank lines and comments are not mistakes, so they are not reported.
    if (!line.trim() || /^[#;>]/.test(line.trim())) continue
    const e = parseEnzymeLine(line)
    if (!e) {
      skipped.push(line.trim().slice(0, 60))
      continue
    }
    const key = e.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    enzymes.push(e)
  }
  return { enzymes, skipped }
}

/** How an enzyme is written back out, so a list can be checked or copied. */
export function enzymeNotation(e: Enzyme): string {
  if (e.top >= 0 && e.top <= e.site.length && e.bottom >= 0 && e.bottom <= e.site.length) {
    // A blunt cutter is one mark: both strands are cut in the same place.
    if (e.top === e.bottom) return `${e.site.slice(0, e.top)}^${e.site.slice(e.top)}`
    const marks = [
      { at: e.top, mark: '^' },
      { at: e.bottom, mark: '_' },
    ].sort((a, b) => b.at - a.at)
    let out = e.site
    for (const m of marks) out = `${out.slice(0, m.at)}${m.mark}${out.slice(m.at)}`
    return out
  }
  return `${e.site}(${e.top - e.site.length}/${e.bottom - e.site.length})`
}
