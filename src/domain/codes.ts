// The number every project and experiment carries.
//
// Stored form: four-digit segments joined by dashes, one segment per level of
// the tree, and an experiment adds its own at the end.
//
//   0001                 project 1
//   0001-0002            sub-project 2 of project 1
//   0001-0002-0003       experiment 3 in that sub-project
//   0001-0000-0003       experiment 3 sitting straight in project 1
//
// The 0000 is the sub-project slot standing empty, so every experiment number
// has the same shape — project, sub-project, experiment — wherever it lives,
// and exports and file names line up in a column and sort as text.
//
// Shown form: the padding is dropped, so 0001-0010-0001 reads 1-10-1. Only
// leading zeros go; a segment that is all zeros keeps one digit.
//
// A code is never reused and never changes once given.

export const WIDTH = 4
/** The empty sub-project slot, for an experiment hanging straight off a project. */
export const NO_SUBPROJECT = '0'.repeat(WIDTH)

export const padSegment = (n: number) => String(Math.max(0, Math.floor(n))).padStart(WIDTH, '0')

const segments = (code: string) => code.split(/[-.]/).filter((s) => s !== '')

/** Stored code → what a person reads: `0001-0010-0001` → `1-10-1`. */
export function showCode(code: string): string {
  if (!code) return ''
  return segments(code)
    .map((s) => (/^\d+$/.test(s) ? String(Number(s)) : s))
    .join('-')
}

/** The reverse, for anything a person types: `1-10-1` → `0001-0010-0001`. */
export function storeCode(shown: string): string {
  return segments(shown)
    .map((s) => (/^\d+$/.test(s) ? padSegment(Number(s)) : s))
    .join('-')
}

/** Highest number already used in `slot` among codes under `prefix`, deleted ones included. */
function highest(codes: string[], prefix: string, depth: number): number {
  return codes.reduce((m, code) => {
    const segs = segments(code)
    if (segs.length !== depth + 1) return m
    if (prefix && !code.startsWith(`${prefix}-`)) return m
    if (!prefix && segs.length !== 1) return m
    const last = segs[segs.length - 1]
    return /^\d+$/.test(last) ? Math.max(m, Number(last)) : m
  }, 0)
}

/** Next free code for a project, or for a sub-project of `parent`. */
export function nextProjectCode(all: { code: string }[], parent?: { code: string } | null): string {
  const prefix = parent ? parent.code : ''
  const depth = prefix ? segments(prefix).length : 0
  const next = highest(
    all.map((p) => p.code),
    prefix,
    depth,
  )
  return prefix ? `${prefix}-${padSegment(next + 1)}` : padSegment(next + 1)
}

/**
 * Next free experiment code inside a project. A top-level project gets the
 * empty sub-project slot put in for it, so the number is always three parts.
 */
export function nextExperimentCode(projectCode: string, inProject: { code: string }[]): string {
  const base = segments(projectCode).length === 1 ? `${projectCode}-${NO_SUBPROJECT}` : projectCode
  const depth = segments(base).length
  const next = highest(
    inProject.map((e) => e.code),
    base,
    depth,
  )
  return `${base}-${padSegment(next + 1)}`
}

/** Sorts 1, 2, 10 and 1-2, 1-10 in number order, padded or not. */
export function compareCodes(a: string, b: string): number {
  const pa = segments(a).map(Number)
  const pb = segments(b).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1)
    if (d) return Number.isNaN(d) ? a.localeCompare(b) : d
  }
  return 0
}

// ------------------------------------------------------- the old numbering

/**
 * The numbering before this: `1`, `1.2` for the tree and a dash for the
 * experiment, `1-3` or `1.2-3`. One pass turns an old code into a new one, so
 * a lab book written under the old scheme keeps working.
 */
export function upgradeCode(old: string, kind: 'project' | 'experiment'): string {
  const tree = old.split('-')
  const levels = tree[0].split('.').filter(Boolean)
  const parts = [...levels, ...tree.slice(1).filter(Boolean)]
  if (kind === 'experiment' && levels.length === 1 && tree.length > 1) parts.splice(1, 0, String(Number(NO_SUBPROJECT)))
  return parts.map((s) => (/^\d+$/.test(s) ? padSegment(Number(s)) : s)).join('-')
}

/** True once every code is already in the new shape, so the upgrade can be skipped. */
export const isNewCode = (code: string) => /^\d{4}(-\d{4})*$/.test(code)
