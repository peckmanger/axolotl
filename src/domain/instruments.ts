// The lab's incubators and microscopes, offered when an Incubation or Imaging
// step asks "which one?". Kept on this device like polymerases and ladders;
// a name typed into a step is remembered so it is offered next time, and the
// list can be tidied in Settings → Protocol editor.

export type InstrumentKind = 'incubator' | 'microscope'

const KEY = 'axolotl:instruments'

const STARTERS: Record<InstrumentKind, string[]> = {
  incubator: ['37 °C CO₂ incubator', '37 °C shaking incubator', '30 °C incubator', 'Heat block', 'Water bath'],
  microscope: ['Widefield', 'Confocal', 'Tissue culture scope', 'Gel imager', 'Blot imager'],
}

type Saved = Partial<Record<InstrumentKind, string[]>>

function read(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return raw && typeof raw === 'object' ? (raw as Saved) : {}
  } catch {
    return {}
  }
}

export function instruments(kind: InstrumentKind): string[] {
  const saved = read()[kind]
  return Array.isArray(saved) ? saved.filter((s) => typeof s === 'string' && s.trim()) : STARTERS[kind]
}

export function setInstruments(kind: InstrumentKind, list: string[]) {
  try {
    const clean = [...new Set(list.map((s) => s.trim()).filter(Boolean))]
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [kind]: clean }))
    window.dispatchEvent(new Event('axolotl-instruments'))
  } catch {
    // storage unavailable
  }
}

/** Remembers a name typed into a step, so it is offered next time. */
export function rememberInstrument(kind: InstrumentKind, name: string) {
  const n = name.trim()
  if (!n) return
  const list = instruments(kind)
  if (!list.some((x) => x.toLowerCase() === n.toLowerCase())) setInstruments(kind, [...list, n])
}
