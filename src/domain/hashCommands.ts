// "#" commands in the protocol editor, the way "/" works in Notion.
//
// Typing # in a step's text opens a menu. What a command puts in the text is
// a token in double braces, written out in words, so a protocol still reads
// as plain text in the folder, in an export, and on a phone that has never
// heard of a custom command:
//
//   {{Tube 3}}            counter   numbered through the whole protocol
//   {{Time 09:00}}        time      a clock time on this day
//   {{Time +1d 09:00}}    time      … or one or more days later
//   {{Temp 37 °C}}        value     a value with its unit
//
// Snippets ("#RT" → "room temperature") are typed out in full and leave no
// token behind.
//
// The built-in commands are listed here; your own live on this device (like
// polymerases and ladders) and are listed with them in Settings.

export type HashKind = 'counter' | 'time' | 'value' | 'snippet'

export interface HashCommand {
  /** What you type after the #, and the first word of the token. No spaces. */
  name: string
  kind: HashKind
  description: string
  /** value: the unit written after the number. */
  unit?: string
  /** snippet: the text it types. */
  text?: string
  builtin?: boolean
}

export const HASH_KINDS: { id: HashKind; label: string; hint: string }[] = [
  { id: 'counter', label: 'Numbered item', hint: 'Numbers itself through the protocol (Tube 1, Tube 2…), or points back at one already there' },
  { id: 'time', label: 'Time of day', hint: 'A clock time, on this day or a later one; no timer' },
  { id: 'value', label: 'Value with a unit', hint: 'Asks for a number and writes it with its unit' },
  { id: 'snippet', label: 'Text snippet', hint: 'Types a phrase you use often' },
]

export const BUILTIN_COMMANDS: HashCommand[] = [
  { name: 'Time', kind: 'time', description: 'A time of day, e.g. start Day 2 at 09:00. No timer; the schedule uses it.' },
  { name: 'Tube', kind: 'counter', description: 'Next tube number, or a tube already named in this protocol' },
  { name: 'Fragment', kind: 'counter', description: 'Next DNA fragment number, or one already named' },
  { name: 'Sample', kind: 'counter', description: 'Next sample number, or one already named' },
  { name: 'Plate', kind: 'counter', description: 'Next plate or dish number' },
  { name: 'Flask', kind: 'counter', description: 'Next flask number' },
  { name: 'Mix', kind: 'counter', description: 'Next master mix or reaction mix' },
  { name: 'Temp', kind: 'value', unit: '°C', description: 'A temperature' },
  { name: 'Speed', kind: 'value', unit: '× g', description: 'A centrifuge speed' },
  { name: 'Volume', kind: 'value', unit: 'µL', description: 'A volume' },
  { name: 'Conc', kind: 'value', unit: 'ng/µL', description: 'A concentration' },
  { name: 'RT', kind: 'snippet', text: 'room temperature', description: 'Types “room temperature”' },
  { name: 'ON', kind: 'snippet', text: 'overnight', description: 'Types “overnight”' },
  { name: 'Ice', kind: 'snippet', text: 'on ice', description: 'Types “on ice”' },
].map((c) => ({ ...c, kind: c.kind as HashKind, builtin: true }))

const KEY = 'axolotl:hash-commands'

function store(): globalThis.Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export const validName = (name: string) => /^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(name)

export function customCommands(): HashCommand[] {
  try {
    const raw = JSON.parse(store()?.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((c): c is HashCommand => !!c && typeof c === 'object' && validName((c as HashCommand).name) && HASH_KINDS.some((k) => k.id === (c as HashCommand).kind))
      .map((c) => ({ ...c, builtin: false }))
  } catch {
    return []
  }
}

export function saveCustomCommands(list: HashCommand[]) {
  try {
    store()?.setItem(KEY, JSON.stringify(list.filter((c) => !c.builtin).map(({ builtin: _b, ...c }) => c)))
    window.dispatchEvent(new Event('axolotl-hash-commands'))
  } catch {
    // storage unavailable: nothing to keep
  }
}

/** Built-in first, then yours; one of yours with a built-in's name replaces it. */
export function allCommands(): HashCommand[] {
  const mine = customCommands()
  const taken = new Set(mine.map((c) => c.name.toLowerCase()))
  return [...BUILTIN_COMMANDS.filter((c) => !taken.has(c.name.toLowerCase())), ...mine]
}

export const commandByName = (name: string, list = allCommands()) => list.find((c) => c.name.toLowerCase() === name.toLowerCase())

/** Commands whose name starts with (then contains) what was typed after the #. */
export function matchCommands(query: string, list = allCommands()): HashCommand[] {
  const q = query.toLowerCase()
  if (!q) return list
  const starts = list.filter((c) => c.name.toLowerCase().startsWith(q))
  const has = list.filter((c) => !starts.includes(c) && (c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)))
  return [...starts, ...has]
}

// ------------------------------------------------------------------ tokens

export const TOKEN = /\{\{([A-Za-z][A-Za-z0-9_-]*)(?:\s+([^{}\n]*?))?\s*\}\}/g

export interface Token {
  name: string
  value: string
  /** Where it is in the text. */
  start: number
  end: number
}

export type Segment = string | Token

/** The text cut into plain runs and tokens. */
export function splitTokens(text: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    out.push({ name: m[1], value: (m[2] ?? '').trim(), start: at, end: at + m[0].length })
    last = at + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export const tokenText = (name: string, value: string) => `{{${name}${value ? ` ${value}` : ''}}}`

export interface TimeValue {
  /** 0 = the same day, 1 = the next day, … */
  dayOffset: number
  /** "09:00" */
  hhmm: string
}

export function parseTime(value: string): TimeValue | null {
  const m = /^(?:\+(\d+)d\s*)?(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const h = Number(m[2])
  const min = Number(m[3])
  if (h > 23 || min > 59) return null
  return { dayOffset: Number(m[1] ?? 0), hhmm: `${String(h).padStart(2, '0')}:${m[3]}` }
}

export const timeValue = (t: TimeValue) => `${t.dayOffset ? `+${t.dayOffset}d ` : ''}${t.hhmm}`

/** How a token reads: "Tube 3", "37 °C", "09:00 next day". */
export function tokenLabel(t: Pick<Token, 'name' | 'value'>, list = allCommands()): string {
  const cmd = commandByName(t.name, list)
  if (cmd?.kind === 'time' || (!cmd && t.name.toLowerCase() === 'time')) {
    const v = parseTime(t.value)
    if (!v) return t.value || t.name
    return v.dayOffset === 0 ? v.hhmm : v.dayOffset === 1 ? `${v.hhmm} next day` : `${v.hhmm}, ${v.dayOffset} days later`
  }
  if (cmd?.kind === 'value') return t.value || cmd.name
  return [t.name, t.value].filter(Boolean).join(' ')
}

/** The kind a token is, for colouring it; unknown names count as counters. */
export const tokenKind = (name: string, list = allCommands()): HashKind => commandByName(name, list)?.kind ?? (name.toLowerCase() === 'time' ? 'time' : 'counter')

/** The text with every token written out in words, for exports and summaries. */
export function tokensToText(text: string, list = allCommands()): string {
  return splitTokens(text)
    .map((s) => (typeof s === 'string' ? s : tokenLabel(s, list)))
    .join('')
}

/** Every #Time in a piece of text, for the schedule. */
export function timeTokens(text: string): TimeValue[] {
  return splitTokens(text)
    .filter((s): s is Token => typeof s !== 'string' && s.name.toLowerCase() === 'time')
    .map((t) => parseTime(t.value))
    .filter((t): t is TimeValue => !!t)
}

/** The numbers a counter already uses across some texts (sorted, no repeats). */
export function counterNumbers(texts: string[], name: string): string[] {
  const seen = new Set<string>()
  for (const text of texts)
    for (const s of splitTokens(text)) if (typeof s !== 'string' && s.name.toLowerCase() === name.toLowerCase() && s.value) seen.add(s.value)
  return [...seen].sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b))
}

/** The next free number for a counter: one more than the highest used. */
export function nextNumber(texts: string[], name: string): number {
  const nums = counterNumbers(texts, name)
    .map((v) => Number.parseInt(v, 10))
    .filter((n) => Number.isFinite(n))
  return nums.length ? Math.max(...nums) + 1 : 1
}

/**
 * The # being typed just before the caret, if any: "#Tu" → { query: "Tu",
 * start: index of the # }. A # inside a word (C#, well #3) does not count.
 */
export function hashQuery(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret)
  const m = /(^|[\s(\[])#([A-Za-z0-9_-]{0,24})$/.exec(before)
  if (!m) return null
  return { query: m[2], start: caret - m[2].length - 1 }
}

/** Replaces the typed "#query" with what the command produces. */
export function insertAtHash(text: string, start: number, caret: number, insert: string): { text: string; caret: number } {
  const next = `${text.slice(0, start)}${insert}${text.slice(caret)}`
  return { text: next, caret: start + insert.length }
}
