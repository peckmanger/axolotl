// Reading a sequence file: GenBank (.gb, .gbk, what SnapGene exports) and
// FASTA. Enough of the format to fill in a plasmid record: its name, how long
// it is, whether it is circular, the sequence, and the features with their
// ranges, names and strands.
//
// SnapGene's own binary .dna format is read too, by domain/snapgene.ts;
// `readSequenceFile` below takes either and gives back the same record.
//
// The parser is forgiving: a line it does not understand is skipped, never
// fatal, because the point is to save typing, not to validate anybody's file.

import { cleanSequence } from './enzymes'
import { plainText } from './markup'
import { FEATURE_KINDS, kindColour, type Feature, type FeatureKind } from './plasmids'

export interface ParsedSequence {
  name: string | null
  length: number | null
  circular: boolean
  sequence: string
  features: Feature[]
  /** Oligos the file carries. Only SnapGene files have any. */
  primers?: ParsedPrimer[]
}

/** A primer as a file gives it: enough to make a repository entry. */
export interface ParsedPrimer {
  name: string
  sequence: string
  note: string | null
}

/** GenBank feature keys worth keeping, and what Axolotl calls them. */
const KEY_KINDS: Record<string, FeatureKind> = {
  CDS: 'cds',
  gene: 'cds',
  promoter: 'promoter',
  terminator: 'terminator',
  rep_origin: 'origin',
  oriT: 'origin',
  primer_bind: 'primer_site',
  protein_bind: 'misc',
  misc_feature: 'misc',
  regulatory: 'promoter',
  RBS: 'promoter',
  sig_peptide: 'tag',
  mat_peptide: 'misc',
  rRNA: 'misc',
  tRNA: 'misc',
  ncRNA: 'misc',
  mobile_element: 'misc',
  LTR: 'misc',
  polyA_signal: 'terminator',
  // Sites SnapGene and UniProt-derived files carry.
  mod_base: 'misc',
  glycosylation: 'glycosylation',
  disulfide: 'disulfide',
  phosphorylation: 'phosphorylation',
}

const SITE_KEYS = FEATURE_KINDS.filter((k) => k.site).map((k) => k.id) as string[]

/** The first of these qualifiers that a feature carries becomes its name. */
const NAME_QUALIFIERS = ['label', 'standard_name', 'gene', 'product', 'note', 'bound_moiety', 'locus_tag']

export function isGenBank(text: string): boolean {
  return /^LOCUS\s/m.test(text) || /^FEATURES\s+Location/m.test(text)
}

export function isFasta(text: string): boolean {
  return /^>/.test(text.trimStart())
}

/** Reads a GenBank or FASTA file. Null when it is neither. */
export function parseSequenceFile(text: string): ParsedSequence | null {
  if (isGenBank(text)) return parseGenBank(text)
  if (isFasta(text)) return parseFasta(text)
  return null
}

function parseFasta(text: string): ParsedSequence {
  const first = text.trimStart().split('\n')[0] ?? ''
  const name = first.replace(/^>\s*/, '').split(/[|,]/)[0].trim().slice(0, 120) || null
  const sequence = cleanSequence(text)
  return { name, length: sequence.length, circular: false, sequence, features: [] }
}

export function parseGenBank(text: string): ParsedSequence {
  const lines = text.split(/\r?\n/)
  const locus = lines.find((l) => l.startsWith('LOCUS')) ?? ''
  const definition = lines.find((l) => l.startsWith('DEFINITION'))?.slice(12).trim() ?? ''
  const locusName = locus.slice(12).trim().split(/\s+/)[0] ?? ''
  const bp = /(\d+)\s+bp/.exec(locus)
  const name = (definition && definition !== '.' ? definition : locusName).slice(0, 120) || null
  const circular = /\bcircular\b/i.test(locus) || !/\blinear\b/i.test(locus)

  // ---- the sequence, from ORIGIN to the end
  const originAt = lines.findIndex((l) => /^ORIGIN/.test(l))
  let sequence = ''
  if (originAt >= 0) {
    for (let i = originAt + 1; i < lines.length; i++) {
      if (/^\/\//.test(lines[i])) break
      sequence += cleanSequence(lines[i].replace(/\d+/g, ''))
    }
  }

  // ---- the features
  const featuresAt = lines.findIndex((l) => /^FEATURES\s/.test(l))
  const features: Feature[] = []
  if (featuresAt >= 0) {
    let current: { key: string; location: string; qualifiers: Record<string, string> } | null = null
    const flush = () => {
      if (!current) return
      const f = featureFrom(current.key, current.location, current.qualifiers)
      if (f) features.push(f)
      current = null
    }
    for (let i = featuresAt + 1; i < lines.length; i++) {
      const line = lines[i]
      if (/^(ORIGIN|\/\/|[A-Z])/.test(line)) break
      const head = /^ {1,10}(\S+)\s+(.+)$/.exec(line)
      if (head && !line.trimStart().startsWith('/')) {
        flush()
        current = { key: head[1], location: head[2].trim(), qualifiers: {} }
        continue
      }
      if (!current) continue
      const qual = /^\s*\/([^=]+)=?"?([^"]*)"?/.exec(line.trim())
      if (line.trim().startsWith('/') && qual) {
        const key = qual[1].trim()
        current.qualifiers[key] = (qual[2] ?? '').trim()
      } else if (/^\s{10,}/.test(line) && !line.includes('=')) {
        // A location continued on the next line, or a wrapped qualifier value.
        const keys = Object.keys(current.qualifiers)
        if (keys.length) current.qualifiers[keys[keys.length - 1]] += ` ${line.trim()}`
        else current.location += line.trim()
      }
    }
    flush()
  }

  const length = sequence.length || (bp ? Number(bp[1]) : null)
  return { name, length, circular, sequence, features }
}

/** The first and last base of a GenBank location, and which strand it is on. */
export function parseLocation(location: string): { start: number; end: number; strand: 1 | -1 } | null {
  const strand: 1 | -1 = /complement/i.test(location) ? -1 : 1
  const numbers = location.match(/\d+/g)
  if (!numbers?.length) return null
  const all = numbers.map(Number).filter((n) => Number.isFinite(n) && n > 0)
  if (!all.length) return null
  // join(1..50,900..1000) on a circular plasmid: the span crossing the origin
  // is the one that starts last, so take the first and last numbers as given.
  const start = all[0]
  const end = all[all.length - 1]
  return { start, end, strand }
}

function featureFrom(key: string, location: string, qualifiers: Record<string, string>): Feature | null {
  const where = parseLocation(location)
  if (!where) return null
  const kind = kindForKey(key, qualifiers)
  // A qualifier may carry markup (an ApE or SnapGene export of an HTML
  // label), which has no place on a map.
  const named = NAME_QUALIFIERS.map((q) => qualifiers[q]).find((v) => v && v !== '.')
  const name = (named ? plainText(named, true).slice(0, 120) : '') || key
  const colourQualifier = /^#[0-9a-f]{6}$/i.test(qualifiers.ApEinfo_fwdcolor ?? '') ? qualifiers.ApEinfo_fwdcolor : null
  return {
    id: crypto.randomUUID(),
    name,
    kind,
    start: where.start,
    end: where.end,
    strand: where.strand,
    colour: colourQualifier ?? kindColour(kind),
    note: qualifiers.note && qualifiers.note !== name ? plainText(qualifiers.note, true).slice(0, 500) || null : null,
    cds_id: null,
    aa: null,
  }
}

export function kindForKey(key: string, qualifiers: Record<string, string>): FeatureKind {
  const text = `${key} ${Object.values(qualifiers).join(' ')}`.toLowerCase()
  const site = SITE_KEYS.find((s) => text.includes(s.slice(0, 6)))
  if (KEY_KINDS[key]) {
    const mapped = KEY_KINDS[key]
    if (mapped === 'cds' && /resistance|ampicillin|kanamycin|bla\b|neo\b|puromycin|chloramphenicol|zeocin|hygromycin/.test(text)) return 'resistance'
    if (mapped === 'cds' && /\b(his|flag|myc|gfp|mcherry|ha|gst|strep|halo|snap)[- ]?tag\b|6xhis|his6/.test(text)) return 'tag'
    return mapped
  }
  if (site) return site as FeatureKind
  return 'misc'
}

/** The name a sequence file goes under: what a plasmid record would be called. */
export const sequenceFileName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'plasmid'

/**
 * Reads whatever was dropped in: a SnapGene .dna file (binary) or a text
 * file in GenBank, ApE or FASTA form. Null when it is none of them.
 */
export async function readSequenceFile(file: Blob & { name?: string }): Promise<ParsedSequence | null> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { isSnapGene, parseSnapGene } = await import('./snapgene')
  if (isSnapGene(bytes)) return parseSnapGene(bytes)
  // A text file may still be anything; a binary one simply does not parse.
  let asText = ''
  try {
    asText = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  } catch {
    return null
  }
  return parseSequenceFile(asText)
}
