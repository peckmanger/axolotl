import { toCsv } from './csv'

// Mouse House (V2.M1.0): cages, the mice in them, and what happened to each.
//
//   * Cages and mice carry a permanent number (C-014, M-0248) that is never
//     reused; your own lab number sits beside it.
//   * How a mouse is marked in its cage is a scheme plus a number. Tail
//     stripes are the only scheme offered. 'ear' is reserved: which notch
//     means which number differs between facilities, so it is not guessed.
//   * The history is only ever added to.

export type Sex = 'female' | 'male' | 'unknown'
export type Fur = 'black' | 'white' | 'brown' | 'other'
export type MouseStatus = 'active' | 'breeding' | 'study' | 'left'
export type MarkingScheme = 'tail' | 'ear'

export const SEXES: { id: Sex; label: string }[] = [
  { id: 'female', label: 'Female' },
  { id: 'male', label: 'Male' },
  { id: 'unknown', label: 'Not known' },
]
export const FURS: { id: Fur; label: string; colour: string }[] = [
  { id: 'black', label: 'black', colour: '#2b2b2b' },
  { id: 'white', label: 'white', colour: '#ffffff' },
  { id: 'brown', label: 'brown', colour: '#8a5a34' },
  { id: 'other', label: 'other', colour: '#9a9a9a' },
]
export const STATUSES: { id: MouseStatus; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'breeding', label: 'Breeding' },
  { id: 'study', label: 'In a study' },
  { id: 'left', label: 'Left the colony' },
]
/** The marking schemes the app draws. A new one is one entry here and one drawing. */
export const MARKING_SCHEMES: { id: MarkingScheme; label: string; max: number; offered: boolean }[] = [
  { id: 'tail', label: 'Tail stripes', max: 3, offered: true },
  { id: 'ear', label: 'Ear clipping', max: 0, offered: false },
]

export const furColour = (f: Fur) => FURS.find((x) => x.id === f)!.colour
export const sexLabel = (s: Sex) => SEXES.find((x) => x.id === s)!.label
export const statusLabel = (s: MouseStatus) => STATUSES.find((x) => x.id === s)!.label

export interface Cage {
  id: string
  number: number
  name: string | null
  location: string | null
  closed_on: string | null
  notes: string | null
  deleted_at?: string | null
}

export interface Mouse {
  id: string
  number: number
  lab_no: string | null
  marking_scheme: MarkingScheme
  marking: number | null
  ear_tag: string | null
  sex: Sex
  born_on: string | null
  arrived_on: string | null
  strain: string | null
  line: string | null
  genotype: string | null
  fur: Fur
  mother_id: string | null
  father_id: string | null
  litter: string | null
  cage_id: string | null
  status: MouseStatus
  experiment_ref: string | null
  responsible: string | null
  features: string | null
  notes: string | null
  // V2.M2.0: what a mouse is in a study for.
  /** The arm of the study it belongs to, as the protocol's element names it. */
  study_group: string | null
  /** The day it was infected: day 0 of its counts. */
  infected_on: string | null
  infecting_parasite: string | null
  /** The cell line it was given, and whether that line came from a transfection. */
  cell_line: string | null
  transfected: boolean
  /** Its own endpoint and bleed interval, where they differ from Settings. */
  endpoint_percent: number | null
  bleed_every_days: number | null
  deleted_at?: string | null
}

export type MouseEventKind = 'added' | 'moved' | 'changed' | 'experiment' | 'left' | 'note' | 'correction'
export const MOUSE_EVENT_KINDS: MouseEventKind[] = ['added', 'moved', 'changed', 'experiment', 'left', 'note', 'correction']

export interface MouseEvent {
  id: string
  mouse_id: string
  kind: MouseEventKind
  text: string
  from_cage: string | null
  to_cage: string | null
  experiment_ref: string | null
  at: string
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const oneOf = <T extends string>(v: unknown, list: readonly { id: T }[], fallback: T): T => (list.some((x) => x.id === v) ? (v as T) : fallback)

export const toCage = (d: Record<string, unknown>): Cage => ({
  id: String(d.id),
  number: Number(d.number) || 0,
  name: str(d.name),
  location: str(d.location),
  closed_on: day(d.closed_on),
  notes: str(d.notes),
  deleted_at: str(d.deleted_at),
})

export const toMouse = (d: Record<string, unknown>): Mouse => ({
  id: String(d.id),
  number: Number(d.number) || 0,
  lab_no: str(d.lab_no),
  marking_scheme: oneOf(d.marking_scheme, MARKING_SCHEMES, 'tail'),
  marking: d.marking === null || d.marking === undefined ? null : Number(d.marking),
  ear_tag: str(d.ear_tag),
  sex: oneOf(d.sex, SEXES, 'unknown'),
  born_on: day(d.born_on),
  arrived_on: day(d.arrived_on),
  strain: str(d.strain),
  line: str(d.line),
  genotype: str(d.genotype),
  fur: oneOf(d.fur, FURS, 'other'),
  mother_id: str(d.mother_id),
  father_id: str(d.father_id),
  litter: str(d.litter),
  cage_id: str(d.cage_id),
  status: oneOf(d.status, STATUSES, 'active'),
  experiment_ref: str(d.experiment_ref),
  responsible: str(d.responsible),
  features: str(d.features),
  notes: str(d.notes),
  study_group: str(d.study_group),
  infected_on: day(d.infected_on),
  infecting_parasite: str(d.infecting_parasite),
  cell_line: str(d.cell_line),
  transfected: d.transfected === true,
  endpoint_percent: num(d.endpoint_percent),
  bleed_every_days: num(d.bleed_every_days),
  deleted_at: str(d.deleted_at),
})

export const toMouseEvent = (d: Record<string, unknown>): MouseEvent => ({
  id: String(d.id),
  mouse_id: String(d.mouse_id ?? ''),
  kind: MOUSE_EVENT_KINDS.includes(d.kind as MouseEventKind) ? (d.kind as MouseEventKind) : 'note',
  text: String(d.text ?? ''),
  from_cage: str(d.from_cage),
  to_cage: str(d.to_cage),
  experiment_ref: str(d.experiment_ref),
  at: str(d.at) ?? new Date().toISOString(),
})

export const cageRow = (c: Cage) => ({ ...c, deleted_at: c.deleted_at ?? null })
export const mouseRow = (m: Mouse) => ({ ...m, deleted_at: m.deleted_at ?? null })
export const mouseEventRow = (e: MouseEvent) => ({ ...e })

// ------------------------------------------------------------- numbering

export const showMouse = (n: number) => `M-${String(n).padStart(4, '0')}`
export const showCage = (n: number) => `C-${String(n).padStart(3, '0')}`
/** Removed records count too, so a number is never handed out twice. */
export const nextNumber = (list: { number: number }[]) => list.reduce((top, x) => Math.max(top, x.number), 0) + 1

export const newCage = (number: number, fields: Partial<Cage> = {}): Cage => ({
  id: crypto.randomUUID(),
  number,
  name: null,
  location: null,
  closed_on: null,
  notes: null,
  deleted_at: null,
  ...fields,
})

export const newMouse = (number: number, fields: Partial<Mouse> = {}): Mouse => ({
  id: crypto.randomUUID(),
  number,
  lab_no: null,
  marking_scheme: 'tail',
  marking: null,
  ear_tag: null,
  sex: 'female',
  born_on: null,
  arrived_on: null,
  strain: null,
  line: null,
  genotype: null,
  fur: 'black',
  mother_id: null,
  father_id: null,
  litter: null,
  cage_id: null,
  status: 'active',
  experiment_ref: null,
  responsible: null,
  features: null,
  notes: null,
  study_group: null,
  infected_on: null,
  infecting_parasite: null,
  cell_line: null,
  transfected: false,
  endpoint_percent: null,
  bleed_every_days: null,
  deleted_at: null,
  ...fields,
})

export const newMouseEvent = (mouseId: string, kind: MouseEventKind, text: string, more: Partial<MouseEvent> = {}): MouseEvent => ({
  id: crypto.randomUUID(),
  mouse_id: mouseId,
  kind,
  text: text.trim().slice(0, 400),
  from_cage: null,
  to_cage: null,
  experiment_ref: null,
  at: new Date().toISOString(),
  ...more,
})

// ----------------------------------------------------------------- rules

/** Settings → Mouse House. */
export interface MouseRules {
  /** Mice per cage before the app asks. */
  cageLimit: number
  warnFull: boolean
  warnAlone: boolean
  scheme: MarkingScheme
  /** The count above which a mouse should be taken off the study soon, %. */
  endpointPercent: number
  warnEndpoint: boolean
  /** How many days between tail bleeds while a study runs. */
  bleedEveryDays: number
  /** Weeks without a positive count after which a mouse can be used again. */
  reuseWeeks: number
}
export const DEFAULT_MOUSE_RULES: MouseRules = {
  cageLimit: 3,
  warnFull: true,
  warnAlone: true,
  scheme: 'tail',
  endpointPercent: 20,
  warnEndpoint: true,
  bleedEveryDays: 2,
  reuseWeeks: 6,
}

export function cleanMouseRules(v: unknown): MouseRules {
  const d = (v ?? {}) as Partial<MouseRules>
  const whole = (x: unknown, fallback: number, lo: number, hi: number) => {
    const n = Math.round(Number(x))
    return Number.isFinite(n) && n >= lo ? Math.min(n, hi) : fallback
  }
  const pc = Number(d.endpointPercent)
  return {
    cageLimit: whole(d.cageLimit, DEFAULT_MOUSE_RULES.cageLimit, 1, 20),
    warnFull: typeof d.warnFull === 'boolean' ? d.warnFull : true,
    warnAlone: typeof d.warnAlone === 'boolean' ? d.warnAlone : true,
    scheme: MARKING_SCHEMES.some((s) => s.id === d.scheme && s.offered) ? d.scheme! : 'tail',
    endpointPercent: Number.isFinite(pc) && pc > 0 && pc <= 100 ? pc : DEFAULT_MOUSE_RULES.endpointPercent,
    warnEndpoint: typeof d.warnEndpoint === 'boolean' ? d.warnEndpoint : true,
    bleedEveryDays: whole(d.bleedEveryDays, DEFAULT_MOUSE_RULES.bleedEveryDays, 1, 365),
    reuseWeeks: whole(d.reuseWeeks, DEFAULT_MOUSE_RULES.reuseWeeks, 1, 52),
  }
}

export const isHere = (m: Mouse) => !m.deleted_at && m.status !== 'left'
export const isOpenCage = (c: Cage) => !c.deleted_at && !c.closed_on
const byMark = (a: Mouse, b: Mouse) => (a.marking ?? 999) - (b.marking ?? 999) || a.number - b.number
export const miceIn = (mice: Mouse[], cageId: string) => mice.filter((m) => isHere(m) && m.cage_id === cageId).sort(byMark)

/** The first marking nobody in the cage carries, or null when all are taken. */
export function freeMarking(mice: Mouse[], cageId: string | null, scheme: MarkingScheme = 'tail', except?: string): number | null {
  const max = MARKING_SCHEMES.find((s) => s.id === scheme)!.max
  const taken = new Set(cageId ? miceIn(mice, cageId).filter((m) => m.id !== except && m.marking_scheme === scheme).map((m) => m.marking) : [])
  for (let i = 1; i <= max; i++) if (!taken.has(i)) return i
  return null
}

export const markingText = (m: Pick<Mouse, 'marking_scheme' | 'marking'>) =>
  m.marking_scheme !== 'tail' ? 'Marking not drawn' : m.marking ? `Tail · ${m.marking} ${m.marking === 1 ? 'stripe' : 'stripes'}` : 'Tail · no stripe'

export const isAlone = (mice: Mouse[], cageId: string, rules: MouseRules) => rules.warnAlone && miceIn(mice, cageId).length === 1

/** What a mouse needs, in words; empty when nothing does. */
export function needsOf(m: Mouse, mice: Mouse[], rules: MouseRules): string[] {
  if (!isHere(m)) return []
  const out: string[] = []
  if (!m.cage_id) return ['Has no cage']
  if (isAlone(mice, m.cage_id, rules)) out.push('Alone in its cage')
  if (rules.warnFull && miceIn(mice, m.cage_id).length > rules.cageLimit) out.push('Cage over the limit')
  if (m.marking && miceIn(mice, m.cage_id).some((x) => x.id !== m.id && x.marking_scheme === m.marking_scheme && x.marking === m.marking)) out.push('Same marking as a cage mate')
  return out
}

/** What to ask before moving a mouse, or an empty list when nothing is off. */
export function moveWarnings(m: Mouse, to: Cage, mice: Mouse[], rules: MouseRules): string[] {
  const out: string[] = []
  const there = miceIn(mice, to.id).filter((x) => x.id !== m.id)
  if (rules.warnFull && there.length + 1 > rules.cageLimit) out.push(`${showCage(to.number)} would hold ${there.length + 1} mice; your limit is ${rules.cageLimit}.`)
  if (rules.warnAlone && m.cage_id && m.cage_id !== to.id && miceIn(mice, m.cage_id).filter((x) => x.id !== m.id).length === 1) out.push('It would leave one mouse alone in the old cage.')
  if (m.marking && there.some((x) => x.marking_scheme === m.marking_scheme && x.marking === m.marking)) out.push(`A mouse in ${showCage(to.number)} already has the same marking.`)
  return out
}

/** The mouse in its new cage, and the line its history gains. Null when it is already there. */
export function moveMouse(m: Mouse, to: Cage | null, cages: Cage[]): { mouse: Mouse; event: MouseEvent } | null {
  if (m.cage_id === (to?.id ?? null)) return null
  const from = cages.find((c) => c.id === m.cage_id)
  const text = to ? (from ? `Moved from ${showCage(from.number)} to ${showCage(to.number)}` : `Put in ${showCage(to.number)}`) : `Taken out of ${from ? showCage(from.number) : 'its cage'}`
  return { mouse: { ...m, cage_id: to?.id ?? null }, event: newMouseEvent(m.id, 'moved', text, { from_cage: m.cage_id, to_cage: to?.id ?? null }) }
}

const WATCHED: { key: keyof Mouse; label: string }[] = [
  { key: 'lab_no', label: 'Lab number' },
  { key: 'marking', label: 'Marking' },
  { key: 'ear_tag', label: 'Ear tag' },
  { key: 'sex', label: 'Sex' },
  { key: 'born_on', label: 'Born' },
  { key: 'arrived_on', label: 'Arrived' },
  { key: 'strain', label: 'Strain' },
  { key: 'line', label: 'Line' },
  { key: 'genotype', label: 'Genotype' },
  { key: 'fur', label: 'Fur' },
  { key: 'litter', label: 'Litter' },
  { key: 'status', label: 'Status' },
  { key: 'responsible', label: 'Responsible' },
  { key: 'features', label: 'Features' },
  { key: 'study_group', label: 'Study group' },
  { key: 'infected_on', label: 'Infected' },
  { key: 'infecting_parasite', label: 'Infecting parasite' },
  { key: 'cell_line', label: 'Cell line' },
  { key: 'transfected', label: 'From a transfection' },
  { key: 'endpoint_percent', label: 'Endpoint' },
  { key: 'bleed_every_days', label: 'Bleed every' },
]

/** One history line per edit, naming what changed; null when nothing watched did. */
export function changeEvent(before: Mouse, after: Mouse): MouseEvent | null {
  const say = (v: unknown) => (v === null || v === undefined || v === '' ? 'empty' : v === true ? 'yes' : v === false ? 'no' : String(v))
  const parts = WATCHED.filter((w) => before[w.key] !== after[w.key]).map((w) => `${w.label}: ${say(before[w.key])} → ${say(after[w.key])}`)
  if (before.mother_id !== after.mother_id || before.father_id !== after.father_id) parts.push('Parents changed')
  if (!parts.length) return null
  return newMouseEvent(after.id, after.status === 'left' && before.status !== 'left' ? 'left' : 'changed', parts.join('; '))
}

export const historyOfMouse = (events: MouseEvent[], mouseId: string) => events.filter((e) => e.mouse_id === mouseId).sort((a, b) => b.at.localeCompare(a.at))

/** Every cage a mouse has been in, oldest first. */
export function cagesOfMouse(events: MouseEvent[], mouseId: string): string[] {
  const out: string[] = []
  for (const e of historyOfMouse(events, mouseId).reverse()) if (e.to_cage && out[out.length - 1] !== e.to_cage) out.push(e.to_cage)
  return out
}

/** The experiments a mouse was linked to, newest first, once each. */
export const experimentsOfMouse = (events: MouseEvent[], mouseId: string) => [
  ...new Set(historyOfMouse(events, mouseId).flatMap((e) => (e.kind === 'experiment' && e.experiment_ref ? [e.experiment_ref] : []))),
]

/** "11 weeks", or days while it is young. */
export function ageText(born: string | null, on: string): string {
  if (!born) return 'not known'
  const days = Math.round((Date.parse(`${on}T12:00:00Z`) - Date.parse(`${born}T12:00:00Z`)) / 86400000)
  if (!Number.isFinite(days) || days < 0) return 'not known'
  if (days < 28) return `${days} day${days === 1 ? '' : 's'}`
  return `${Math.floor(days / 7)} weeks`
}

// --------------------------------------------------------- lists and files

export type CageSort = 'number' | 'full' | 'location'
export type CageGroup = 'none' | 'experiment' | 'strain' | 'location'

export function groupCages(cages: Cage[], mice: Mouse[], by: CageGroup, sort: CageSort, nameOf: (experimentId: string) => string): { label: string; cages: Cage[] }[] {
  const sorted = [...cages].sort((a, b) => {
    if (sort === 'full') return miceIn(mice, b.id).length - miceIn(mice, a.id).length || a.number - b.number
    if (sort === 'location') return (a.location ?? '~').localeCompare(b.location ?? '~', undefined, { numeric: true }) || a.number - b.number
    return a.number - b.number
  })
  if (by === 'none') return sorted.length ? [{ label: '', cages: sorted }] : []
  const label = (c: Cage) => {
    if (by === 'location') return c.location ?? 'No location'
    const seen = [...new Set(miceIn(mice, c.id).map((m) => (by === 'strain' ? m.strain : m.experiment_ref && nameOf(m.experiment_ref))).filter((x): x is string => !!x))]
    return seen.length > 1 ? 'Mixed' : (seen[0] ?? (by === 'strain' ? 'No strain' : 'No experiment'))
  }
  const groups = new Map<string, Cage[]>()
  for (const c of sorted) groups.set(label(c), [...(groups.get(label(c)) ?? []), c])
  return [...groups].map(([l, list]) => ({ label: l, cages: list })).sort((a, b) => Number(a.label.startsWith('No ')) - Number(b.label.startsWith('No ')) || a.label.localeCompare(b.label, undefined, { numeric: true }))
}

export type MouseSort = 'number' | 'cage' | 'strain' | 'sex' | 'status' | 'fur' | 'needs' | 'born'

export function sortMice(list: Mouse[], by: MouseSort, up: boolean, cageNo: (id: string | null) => number, needs: (m: Mouse) => number): Mouse[] {
  const key = (m: Mouse): string | number => {
    switch (by) {
      case 'cage':
        return cageNo(m.cage_id)
      case 'needs':
        return -needs(m)
      case 'born':
        return m.born_on ?? '9999'
      case 'number':
        return m.number
      default:
        return m[by] ?? '~'
    }
  }
  return [...list].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
    // The column turns around, the tie-break does not: two mice in the same
    // cage stay in number order whichever way the column points.
    return c * (up ? 1 : -1) || a.number - b.number
  })
}

export const mouseMatches = (m: Mouse, cage: Cage | undefined, q: string) => {
  const hay = [showMouse(m.number), m.lab_no, m.ear_tag, m.strain, m.line, m.genotype, m.litter, m.responsible, m.study_group, m.infecting_parasite, m.cell_line, cage && showCage(cage.number), cage?.name].filter(Boolean).join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))
}

export interface MouseLookups {
  cage: (id: string | null) => Cage | undefined
  mouse: (id: string | null) => Mouse | undefined
  experiment: (id: string | null) => string
}

/** The fields of one mouse in words: the CSV columns and the printed card. */
export function mouseFacts(m: Mouse, look: MouseLookups): { label: string; value: string }[] {
  const cage = look.cage(m.cage_id)
  const parent = (id: string | null) => {
    const p = look.mouse(id)
    return p ? showMouse(p.number) : ''
  }
  return [
    { label: 'Mouse', value: showMouse(m.number) },
    { label: 'Lab number', value: m.lab_no ?? '' },
    { label: 'Cage', value: cage ? showCage(cage.number) : '' },
    { label: 'Marking', value: markingText(m) },
    { label: 'Ear tag or RFID', value: m.ear_tag ?? '' },
    { label: 'Sex', value: sexLabel(m.sex) },
    { label: 'Born', value: m.born_on ?? '' },
    { label: 'Arrived', value: m.arrived_on ?? '' },
    { label: 'Strain', value: m.strain ?? '' },
    { label: 'Line', value: m.line ?? '' },
    { label: 'Genotype', value: m.genotype ?? '' },
    { label: 'Fur', value: m.fur },
    { label: 'Mother', value: parent(m.mother_id) },
    { label: 'Father', value: parent(m.father_id) },
    { label: 'Litter', value: m.litter ?? '' },
    { label: 'Status', value: statusLabel(m.status) },
    { label: 'Study group', value: m.study_group ?? '' },
    { label: 'Infected', value: m.infected_on ?? '' },
    { label: 'Infecting parasite', value: m.infecting_parasite ?? '' },
    { label: 'Cell line', value: m.cell_line ?? '' },
    { label: 'From a transfection', value: m.transfected ? 'yes' : '' },
    { label: 'Latest experiment', value: look.experiment(m.experiment_ref) },
    { label: 'Responsible', value: m.responsible ?? '' },
    { label: 'Features', value: m.features ?? '' },
    { label: 'Notes', value: m.notes ?? '' },
  ]
}

export function miceCsv(list: Mouse[], look: MouseLookups): string {
  if (!list.length) return ''
  const rows = list.map((m) => mouseFacts(m, look))
  return toCsv([rows[0].map((f) => f.label), ...rows.map((r) => r.map((f) => f.value))])
}
