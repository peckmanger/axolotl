import type { Module } from './modules'
import { experimentProtocols, type Experiment, type ExperimentSettings } from './projects'
import type { ProtocolVersion } from './protocols'

// The experiment as a list of blocks (V2.18.0), and the result elements that
// go in it (V2.19.0).
//
// A protocol is written once and run many times; an experiment is written
// once and happens once. So the experiment gets the same builder, with its
// own small set of blocks: why you did it, which protocols it ran, what you
// did differently, and what came out.
//
// The blocks live in `settings`, which is already JSON, so none of this needs
// a migration. The protocol blocks stay the one truth about which protocols
// the experiment runs: `withBlocks` writes the protocol list back out of
// them, so everything that already reads `experimentProtocols` is unaffected.

export const BLOCK_TYPES = ['aim', 'background', 'protocol', 'deviation', 'reading', 'count', 'gel', 'imaging', 'table', 'verdict'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]

export const VERDICTS = ['worked', 'partly', 'failed', 'unclear'] as const
export type Verdict = (typeof VERDICTS)[number]

export interface XBlock {
  id: string
  type: BlockType
  /** Aim, background, deviation, imaging note, the line under a verdict. */
  text?: string
  /** Protocol block: which protocol it runs. */
  templateId?: string
  /**
   * Which version of it (V2.25.0). A protocol gains versions over time, and an
   * experiment planned around v2 should keep running v2 even once v3 exists.
   * Missing = whichever version is runnable now, which is what every
   * experiment did before.
   */
  versionId?: string
  /** Reading and count: what was measured, and what it came to. */
  label?: string
  value?: string
  unit?: string
  /** Reading and count, one per arm of the conditions: arm name → value. */
  perArm?: Record<string, string>
  /** Gel result: what each lane showed, in order. */
  lanes?: string[]
  /** Table: a small grid written here, not in the protocol. */
  columns?: string[]
  rows?: string[][]
  /** Verdict. */
  verdict?: Verdict
  /** The protocol module this result answers, when it was offered for one. */
  forModule?: string
}

export interface BlockInfo {
  type: BlockType
  group: 'basics' | 'protocol' | 'results'
  label: string
  hint: string
}

export const BLOCK_INFO: BlockInfo[] = [
  { type: 'aim', group: 'basics', label: 'Aim', hint: 'What this experiment is for' },
  { type: 'background', group: 'basics', label: 'Background', hint: 'A paragraph and references' },
  { type: 'protocol', group: 'protocol', label: 'Protocol', hint: 'Pick one from the shelf' },
  { type: 'deviation', group: 'protocol', label: 'Deviation', hint: 'What you did differently' },
  { type: 'reading', group: 'results', label: 'Reading', hint: 'A number with a unit' },
  { type: 'count', group: 'results', label: 'Count', hint: 'How many, per arm if you like' },
  { type: 'gel', group: 'results', label: 'Gel result', hint: 'Lanes and what they show' },
  { type: 'imaging', group: 'results', label: 'Imaging note', hint: 'What the microscope showed' },
  { type: 'table', group: 'results', label: 'Table', hint: 'A small grid of numbers' },
  { type: 'verdict', group: 'results', label: 'Verdict', hint: 'Did it work?' },
]

export const BLOCK_GROUPS: { id: BlockInfo['group']; label: string }[] = [
  { id: 'basics', label: 'Intro and basics' },
  { id: 'protocol', label: 'Protocol' },
  { id: 'results', label: 'Results' },
]

/**
 * The version of a protocol a block runs: the one it names if that version is
 * still there and locked, otherwise the newest runnable one (V2.25.0).
 */
export function blockVersion<V extends { id: string; locked: boolean }>(block: XBlock, versions: V[], runnable: V | null, latest: V): V {
  const named = block.versionId ? versions.find((v) => v.id === block.versionId && v.locked) : undefined
  return named ?? runnable ?? latest
}

export const blockInfo = (type: BlockType): BlockInfo => BLOCK_INFO.find((b) => b.type === type) ?? BLOCK_INFO[0]

export function newBlock(type: BlockType, fields: Partial<XBlock> = {}): XBlock {
  const base: XBlock = { id: crypto.randomUUID(), type }
  if (type === 'table') return { ...base, columns: ['', ''], rows: [['', '']], ...fields }
  if (type === 'gel') return { ...base, lanes: [''], ...fields }
  if (type === 'verdict') return { ...base, verdict: 'worked', ...fields }
  return { ...base, ...fields }
}

const str = (v: unknown) => (v == null ? '' : String(v))

function toBlock(d: Record<string, unknown>): XBlock | null {
  const type = str(d.type) as BlockType
  if (!(BLOCK_TYPES as readonly string[]).includes(type)) return null
  const grid = (v: unknown) => (Array.isArray(v) ? v.map((r) => (Array.isArray(r) ? r.map(str) : [])) : undefined)
  const list = (v: unknown) => (Array.isArray(v) ? v.map(str) : undefined)
  const perArm = d.perArm && typeof d.perArm === 'object' ? Object.fromEntries(Object.entries(d.perArm as object).map(([k, v]) => [k, str(v)])) : undefined
  return {
    id: str(d.id) || crypto.randomUUID(),
    type,
    text: d.text == null ? undefined : str(d.text),
    templateId: d.templateId == null ? undefined : str(d.templateId),
    versionId: d.versionId == null ? undefined : str(d.versionId),
    label: d.label == null ? undefined : str(d.label),
    value: d.value == null ? undefined : str(d.value),
    unit: d.unit == null ? undefined : str(d.unit),
    perArm,
    lanes: list(d.lanes),
    columns: list(d.columns),
    rows: grid(d.rows),
    verdict: (VERDICTS as readonly string[]).includes(str(d.verdict)) ? (d.verdict as Verdict) : undefined,
    forModule: d.forModule == null ? undefined : str(d.forModule),
  }
}

/**
 * The experiment's blocks. An experiment written before the builder existed
 * has none, so one is made out of what it already holds: its aim (the first
 * paragraph of its notes is not touched — only the protocols it runs), so
 * nothing is invented and nothing is lost.
 */
export function blocksOf(x: Experiment): XBlock[] {
  const saved = Array.isArray(x.settings.blocks) ? (x.settings.blocks as Record<string, unknown>[]).map(toBlock).filter((b): b is XBlock => !!b) : null
  if (saved?.length) return saved
  return experimentProtocols(x).map((templateId) => newBlock('protocol', { templateId }))
}

/** The change that saves the blocks, keeping the protocol list in step with them. */
export function withBlocks(x: Experiment, blocks: XBlock[]): Pick<Experiment, 'protocol_template_id' | 'settings'> {
  const ids = blocks.filter((b) => b.type === 'protocol' && b.templateId).map((b) => b.templateId!)
  const seen = ids.filter((id, i) => ids.indexOf(id) === i)
  const settings: ExperimentSettings = {
    ...x.settings,
    blocks: blocks as unknown as unknown[],
    protocols: seen.length ? seen.map((templateId) => ({ templateId })) : undefined,
  }
  if (!seen.length) delete settings.protocols
  return { protocol_template_id: seen[0] ?? null, settings }
}

/** Moves a block, by drag or by the arrows. Out-of-range indexes are left alone. */
export function moveBlock(blocks: XBlock[], from: number, to: number): XBlock[] {
  if (from < 0 || from >= blocks.length || to < 0 || to >= blocks.length || from === to) return blocks
  const next = blocks.slice()
  const [it] = next.splice(from, 1)
  next.splice(to, 0, it)
  return next
}

export function insertBlock(blocks: XBlock[], block: XBlock, at: number): XBlock[] {
  const next = blocks.slice()
  next.splice(Math.max(0, Math.min(at, next.length)), 0, block)
  return next
}

/** A one-line summary of a block, for the card when it is closed. */
export function blockSummary(b: XBlock, protocolName?: (id: string) => string): string {
  switch (b.type) {
    case 'protocol':
      return b.templateId ? (protocolName?.(b.templateId) ?? 'A protocol') : 'No protocol picked yet'
    case 'reading':
    case 'count': {
      const arms = Object.entries(b.perArm ?? {}).filter(([, v]) => v.trim())
      if (arms.length) return arms.map(([k, v]) => `${k} ${v}${b.unit ?? ''}`).join(' · ')
      return [b.label, [b.value, b.unit].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Nothing written yet'
    }
    case 'gel': {
      const lanes = (b.lanes ?? []).filter((l) => l.trim())
      return lanes.length ? `${lanes.length} lane${lanes.length === 1 ? '' : 's'} · ${lanes[0]}` : 'No lanes written yet'
    }
    case 'table': {
      const rows = b.rows?.length ?? 0
      const cols = b.columns?.length ?? 0
      return `${rows} row${rows === 1 ? '' : 's'} × ${cols} column${cols === 1 ? '' : 's'}`
    }
    case 'verdict':
      return VERDICT_WORD[b.verdict ?? 'unclear']
    default:
      return (b.text ?? '').trim().split('\n')[0] || 'Nothing written yet'
  }
}

export const VERDICT_WORD: Record<Verdict, string> = {
  worked: 'It worked',
  partly: 'It partly worked',
  failed: 'It did not work',
  unclear: 'Not clear yet',
}

// ---------------------------------------------------------------- materials

export type MaterialKind = 'reagent' | 'equipment' | 'instrument' | 'culture' | 'sample' | 'plasmid'

export interface Material {
  key: string
  kind: MaterialKind
  name: string
  /** What the protocol asked for: "2 µL", "37 °C", a microscope's settings. */
  detail: string | null
  /** The record it points at, when the protocol named one. */
  id: string | null
  protocol: string
}

/**
 * Everything the experiment's protocols use, gathered once (V2.18.0). The
 * same reagent in three steps is one line, because the question it answers is
 * "what do I need to have", not "how often is it mentioned".
 */
export function materialsOf(versions: { name: string; modules: Module[] }[]): Material[] {
  const out = new Map<string, Material>()
  const add = (m: Material) => {
    if (!m.name.trim()) return
    if (!out.has(m.key)) out.set(m.key, m)
  }
  for (const v of versions) {
    for (const m of v.modules) {
      if (m.type === 'reagent')
        add({ key: `reagent:${m.reagentId ?? m.name.toLowerCase()}`, kind: 'reagent', name: m.name, detail: [m.amount, m.unit].filter(Boolean).join(' ') || null, id: m.reagentId ?? null, protocol: v.name })
      if (m.type === 'equipment') add({ key: `equipment:${m.name.toLowerCase()}`, kind: 'equipment', name: m.name, detail: m.leadDays ? `book ${m.leadDays} day${m.leadDays === 1 ? '' : 's'} ahead` : null, id: null, protocol: v.name })
      if (m.type === 'incubation' && m.incubator)
        add({ key: `instrument:${m.incubator.toLowerCase()}`, kind: 'instrument', name: m.incubator, detail: m.temperature || null, id: null, protocol: v.name })
      if (m.type === 'imaging' && m.microscope)
        add({ key: `instrument:${m.microscope.toLowerCase()}`, kind: 'instrument', name: m.microscope, detail: m.settings ?? null, id: null, protocol: v.name })
    }
  }
  return [...out.values()]
}

/**
 * The protocol versions an experiment actually runs: the version each
 * protocol block names, and otherwise the newest locked one (V2.25.0).
 */
export function versionsOf(
  templates: { templateId: string; versions: ProtocolVersion[]; runnable: ProtocolVersion | null; latest: ProtocolVersion }[],
  ids: string[],
  blocks: XBlock[] = [],
) {
  return ids.flatMap((id) => {
    const t = templates.find((x) => x.templateId === id)
    if (!t) return []
    const block = blocks.find((b) => b.type === 'protocol' && b.templateId === id)
    return [block ? blockVersion(block, t.versions, t.runnable, t.latest) : (t.runnable ?? t.latest)]
  })
}
