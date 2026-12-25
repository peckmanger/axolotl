import { demoPapers } from './papers'
import { addDays, today as todayOf } from '../domain/calendar'
import { fragmentKey, productKey } from '../domain/dnaPlans'
import { cutsFor, fragments } from '../domain/enzymes'
import { newGel, newLane } from '../domain/gels'
import { MODULE_SCHEMA_VERSION, type Module } from '../domain/modules'
import type { Kind, Row } from '../storage/kinds'

// The demo site's lab (V2.7.0). A believable afternoon in a malaria lab:
// three projects, experiments either side of today, two protocols, a plasmid
// and its primers, two cultures with a fortnight of counts, a shelf of
// reagents, this week's calendar and a few to-dos.
//
// Everything is written relative to the day the demo is opened, so it never
// looks stale, and every id is fixed so a reload gives the same lab.

export interface DemoData {
  records: { kind: Kind; row: Row }[]
}

const id = (prefix: string, n: number | string) => `demo-${prefix}-${n}`
const at = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString()

function text(n: string, body: string, extra: Partial<Module> = {}): Module {
  return { id: n, type: 'text', body, ...extra } as Module
}

function protocolThaw(): Module[] {
  return [
    { id: 'm-t-day1', type: 'day', label: 'Day 1 · thaw', day: 1, start: '09:00' },
    text('m-t-1', 'Take the vial out of liquid nitrogen and carry it to the hood on dry ice.', { estimateMinutes: 5, title: 'Fetch the vial' }),
    { id: 'm-t-2', type: 'timer', label: 'Thaw at 37 °C', seconds: 120, note: 'Until only a sliver of ice is left.', estimateMinutes: 3 } as Module,
    {
      id: 'm-t-3',
      type: 'reagent',
      name: 'RPMI 1640, complete',
      amount: '10',
      unit: 'mL',
      note: 'Warmed to 37 °C.',
      reagentId: id('reagent', 'rpmi'),
      estimateMinutes: 5,
    } as Module,
    { id: 'm-t-4', type: 'checklist', items: ['Add 0.2 vol of 12 % NaCl drop by drop', 'Stand 5 min', 'Add 10 vol of 1.6 % NaCl', 'Spin 500 g, 5 min'], title: 'Salt gradient', estimateMinutes: 20 } as Module,
    { id: 'm-t-5', type: 'incubation', incubator: 'Gas incubator 2', temperature: '37 °C', seconds: 16 * 3600, timer: false, note: '5 % CO₂, 5 % O₂.', title: 'Settle overnight' } as Module,
    { id: 'm-t-day2', type: 'day', label: 'Day 2 · first count', day: 2, start: '09:30' },
    text('m-t-6', 'Make a thin smear, stain with Giemsa and count 1,000 red cells.', { estimateMinutes: 25, title: 'Count' }),
    { id: 'm-t-7', type: 'table', columns: ['Field', 'Infected', 'Total'], rows: [['1', '', ''], ['2', '', ''], ['3', '', '']], editableAtRun: true, title: 'Counts' } as Module,
  ]
}

function protocolPcr(): Module[] {
  return [
    { id: 'm-p-day1', type: 'day', label: 'Day 1', day: 1, start: '10:00' },
    {
      id: 'm-p-cond',
      type: 'conditions',
      title: 'Conditions',
      set: {
        variables: [{ id: 'v-anneal', name: 'Annealing', kind: 'number', unit: '°C' }],
        arms: [
          { id: 'a-58', name: '58 °C', values: { 'v-anneal': '58' } },
          { id: 'a-62', name: '62 °C', values: { 'v-anneal': '62' } },
          { id: 'a-66', name: '66 °C', values: { 'v-anneal': '66' } },
        ],
        replicates: 1,
      },
    } as unknown as Module,
    text('m-p-1', 'Thaw the polymerase buffer, the primers and the template on ice. Keep the enzyme in the block.', { estimateMinutes: 10, title: 'Set up' }),
    { id: 'm-p-2', type: 'calculator', calc: 'pcr', inputs: { reactions: 6, volume: 25 }, note: 'Master mix for six reactions, 10 % over.', title: 'Master mix' } as Module,
    { id: 'm-p-3', type: 'reagent', name: 'Q5 High-Fidelity polymerase', amount: '0.25', unit: 'µL per reaction', reagentId: id('reagent', 'q5'), estimateMinutes: 5 } as Module,
    { id: 'm-p-4', type: 'table', columns: ['Step', 'Temperature', 'Time'], rows: [['Initial', '98 °C', '30 s'], ['Denature ×30', '98 °C', '10 s'], ['Anneal ×30', '{Annealing}', '20 s'], ['Extend ×30', '72 °C', '45 s'], ['Final', '72 °C', '2 min']], editableAtRun: false, title: 'Cycling', perCondition: true } as Module,
    { id: 'm-p-5', type: 'equipment', name: 'Thermocycler C1000', leadDays: 1, note: 'Block A if it is free.' } as Module,
    { id: 'm-p-day2', type: 'day', label: 'Day 2 · gel', day: 2, start: '09:00' },
    { id: 'm-p-6', type: 'calculator', calc: 'agarose', inputs: { percent: 1, volume: 100 }, title: 'Pour the gel' } as Module,
    text('m-p-7', 'Load 5 µL of each reaction beside the 1 kb ladder. Run 100 V for 35 min.', { estimateMinutes: 45, title: 'Run the gel' }),
    { id: 'm-p-8', type: 'callout', tone: 'tip', body: 'A faint band at 58 °C and a clean one at 62 °C is the usual result here.' } as Module,
  ]
}


/**
 * Cloning, the V2.21.0–V2.24.0 way: the plasmid as an element, a PCR and a
 * digest that both read it, a gel that takes its lanes from the PCR, and a
 * Gibson step that joins the two numbered fragments.
 */
function protocolClone(plasmidId: string, thermocycler: string): Module[] {
  // The vector is the whole plasmid cut once, which is what the digest below
  // works out for itself; the key has to match so the Gibson step can pick it.
  const vector = fragments(SEQ, cutsFor(SEQ, ['NruI'], true), true)[0]
  const insertKey = productKey('m-c-pcr', 0)
  const vectorKey = productKey('m-c-digest', 0)
  return [
    // The DNA this protocol works on, gathered at the top (V2.25.0).
    { id: 'm-c-dna', type: 'dna_used' } as Module,
    { id: 'm-c-seq', type: 'sequence', plasmidId, name: 'pK13-GFP', circular: true, view: 'map', title: 'The plasmid', note: 'Everything below reads this element, so the sequence is written down once.' } as Module,
    { id: 'm-c-day1', type: 'day', label: 'Day 1 · the two pieces', day: 1, start: '09:00' },
    {
      id: 'm-c-pcr',
      type: 'pcr',
      templateModule: 'm-c-seq',
      // A matched pair over the GFP cassette, straight out of the designer in
      // this same version: both 60.0 °C, 892 bp between them.
      forward: 'TTGTGAACTACGCAATGGGT',
      reverse: 'CCTTAGCGAGTAGCGTGAAT',
      polymeraseId: 'q5',
      reactions: 2,
      controls: ['no_template', 'positive'],
      keepProduct: true,
      title: 'Amplify GFP',
    } as Module,
    {
      id: 'm-c-digest',
      type: 'digest',
      templateModule: 'm-c-seq',
      enzymes: ['NruI'],
      dnaUg: 1,
      dnaNgPerUl: 200,
      reactionUl: 50,
      keep: [fragmentKey(vector)],
      includeControls: true,
      title: 'Open the backbone',
    } as Module,
    {
      id: 'm-c-gel',
      type: 'gel',
      // The plan the bar worked out from the PCR above, already put into the
      // lanes — which is what the button does.
      gel: {
        ...newGel('agarose', 5),
        percent: '1.5 %',
        ladderId: 'neb-50bp',
        lanes: [
          { ...newLane('Ladder', true) },
          { ...newLane('PCR 1'), expected: '892 bp' },
          { ...newLane('PCR 2'), expected: '892 bp' },
          { ...newLane('No-template control'), note: 'Nothing expected.' },
          { ...newLane('Positive control'), expected: '892 bp' },
        ],
      },
      analyses: 'm-c-pcr',
      followSource: true,
      title: 'Check the product',
    } as Module,
    { id: 'm-c-day2', type: 'day', label: 'Day 2 · assembly', day: 2, start: '09:30' },
    {
      id: 'm-c-gibson',
      type: 'gibson',
      vector: vectorKey,
      inserts: [insertKey],
      concentrations: { [vectorKey]: 55, [insertKey]: 30 },
      reactionUl: 20,
      vectorPmol: 0.05,
      insertRatio: 2,
      includeControls: true,
      title: 'Gibson assembly',
    } as Module,
    { id: 'm-c-inst', type: 'instrument', instrumentId: thermocycler, settings: '50 °C, lid 55 °C', title: 'On the block', note: 'Any block will do, as long as the lid is heated.' } as Module,
    text('m-c-end', 'Transform 2 µL into competent cells and plate on ampicillin. Pick four colonies in the morning.', { estimateMinutes: 30, title: 'Transform' }),
  ]
}

const SEQ = (() => {
  // A short, plausible plasmid: ~3.2 kb of mixed sequence, fixed per build.
  let x = 7
  const bases = 'ACGT'
  let out = ''
  for (let i = 0; i < 3200; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    // The high bits, not the low ones: the low bits of a linear congruential
    // generator barely move, and x % 4 made this plasmid 3,200 A's.
    out += bases[Math.floor(x / 65536) % 4]
  }
  return out
})()

export function demoRecords(now = new Date()): { kind: Kind; row: Row }[] {
  const today = todayOf(now)
  const d = (n: number) => addDays(today, n)
  const out: { kind: Kind; row: Row }[] = []
  const add = (kind: Kind, row: Row) => out.push({ kind, row })

  // ---------------------------------------------------------- projects
  add('projects', { id: id('project', 1), parent_id: null, code: '0001', name: 'Artemisinin tolerance in field isolates', colour: '#ff5000', status: 'active', due_date: d(120), notes: 'Ring-stage survival across the 2026 isolates.', offloaded_at: null, deleted_at: null })
  add('projects', { id: id('project', 2), parent_id: id('project', 1), code: '0001-0001', name: 'Kelch13 variants', colour: '#3b82f6', status: 'active', due_date: d(60), notes: null, offloaded_at: null, deleted_at: null })
  add('projects', { id: id('project', 3), parent_id: null, code: '0002', name: 'Gametocyte conversion', colour: '#10b981', status: 'active', due_date: null, notes: 'Stress conditions that push conversion.', offloaded_at: null, deleted_at: null })
  add('projects', { id: id('project', 4), parent_id: null, code: '0003', name: 'Method development', colour: '#6b7280', status: 'paused', due_date: null, notes: 'Parked until the new plate reader arrives.', offloaded_at: null, deleted_at: null })

  // ---------------------------------------------------------- protocols
  add('protocol_versions', { id: id('pv', 'thaw1'), template_id: id('tmpl', 'thaw'), version_no: 1, name: 'Thawing a parasite stabilate', folder: 'Culture', tags: ['culture', 'thaw'], modules: protocolThaw(), schema_version: MODULE_SCHEMA_VERSION, locked: true, archived_at: null, deleted_at: null })
  add('protocol_versions', { id: id('pv', 'pcr1'), template_id: id('tmpl', 'pcr'), version_no: 1, name: 'Kelch13 PCR and gel', folder: 'Cloning/PCR', tags: ['pcr', 'kelch13'], modules: protocolPcr(), schema_version: MODULE_SCHEMA_VERSION, locked: true, archived_at: null, deleted_at: null })
  add('protocol_versions', { id: id('pv', 'clone1'), template_id: id('tmpl', 'clone'), version_no: 1, name: 'Clone GFP into pK13 (Gibson)', folder: 'Cloning/Assembly', tags: ['cloning', 'gibson'], modules: protocolClone(id('plasmid', 1), id('instrument', 1)), schema_version: MODULE_SCHEMA_VERSION, locked: false, archived_at: null, deleted_at: null })
  add('protocol_versions', {
    id: id('pv', 'srsa1'),
    template_id: id('tmpl', 'srsa'),
    version_no: 1,
    name: 'Ring-stage survival assay (0–3 h)',
    folder: 'Assays',
    tags: ['rsa', 'artemisinin'],
    modules: [
      { id: 'm-r-day1', type: 'day', label: 'Day 1 · synchronise', day: 1, start: '08:30' },
      text('m-r-1', 'Sorbitol-synchronise the culture and let it go back to 0–3 h rings.', { estimateMinutes: 40 }),
      { id: 'm-r-2', type: 'timer', label: 'Sorbitol, room temperature', seconds: 600, estimateMinutes: 12 } as Module,
      { id: 'm-r-3', type: 'callout', tone: 'warning', body: 'Keep the window tight: past 3 h the assay reads differently.' } as Module,
      { id: 'm-r-day2', type: 'day', label: 'Day 2 · pulse', day: 2, start: '09:00' },
      { id: 'm-r-4', type: 'incubation', incubator: 'Gas incubator 1', temperature: '37 °C', seconds: 6 * 3600, timer: true, note: '700 nM dihydroartemisinin or DMSO.', title: '6 h pulse' } as Module,
      { id: 'm-r-5', type: 'plate', format: 24, conditions: [{ id: 'c-dha', name: 'DHA 700 nM', colour: '#ff5000' }, { id: 'c-dmso', name: 'DMSO', colour: '#6b7280' }], wells: { A1: 'c-dha', A2: 'c-dha', A3: 'c-dha', B1: 'c-dmso', B2: 'c-dmso', B3: 'c-dmso' }, title: 'Plate layout' } as Module,
    ],
    schema_version: MODULE_SCHEMA_VERSION,
    locked: false,
    archived_at: null,
    deleted_at: null,
  })

  // ---------------------------------------------------------- experiments
  const experiment = (n: number, project: string, code: string, name: string, status: string, day: string | null, tmpl: string | null, results = '', signed: string | null = null) =>
    add('experiments', { id: id('experiment', n), project_id: project, code, name, status, planned_date: day, protocol_template_id: tmpl, notes: null, results, settings: { replicates: 1, protocols: tmpl ? [{ templateId: tmpl }] : [], layout: 'sequence' }, signed_at: signed, signed_by: signed ? 'Demo user' : null, corrections: [], deleted_at: null })

  experiment(1, id('project', 2), '0001-0001-0001', 'RSA on isolate PF-2026-11', 'done', d(-9), id('tmpl', 'srsa'), '**Survival 4.1 %** against 0.3 % for the 3D7 control, so this isolate sits above the tolerance line. Repeat with a fresh thaw before it goes in the paper.', at(d(-7), '16:20'))
  experiment(2, id('project', 2), '0001-0001-0002', 'Kelch13 genotyping, isolates 11–16', 'running', d(-1), id('tmpl', 'pcr'), 'Bands at 62 °C are clean; 58 °C has a second product around 400 bp.')
  experiment(3, id('project', 1), '0001-0000-0003', 'Thaw PF-2026-17 and PF-2026-18', 'planned', d(1), id('tmpl', 'thaw'))
  experiment(4, id('project', 3), '0002-0000-0001', 'Choline depletion, conversion over 96 h', 'running', d(-3), null, 'Day 3 smears are made, counts on Monday.')
  experiment(5, id('project', 3), '0002-0000-0002', 'Serum vs AlbuMAX conversion', 'planned', d(6), null)
  experiment(6, id('project', 1), '0001-0000-0004', 'RSA on isolate PF-2026-12', 'planned', d(3), id('tmpl', 'srsa'))
  // A running study on mice (V2.M2.0), so the Mouse House has counts to draw.
  experiment(7, id('project', 3), '0002-0000-0003', 'Berghei ANKA, treated against vehicle', 'running', d(-5), null, 'Day 5 counts are in; the vehicle group is climbing.')

  // ---------------------------------------------------------- a finished run
  add('runs', { id: id('run', 1), protocol_version_id: id('pv', 'srsa1'), experiment_ref: id('experiment', 1), protocol_snapshot: { id: id('pv', 'srsa1'), name: 'Ring-stage survival assay (0–3 h)', version_no: 1, modules: [] }, status: 'finished', started_at: at(d(-9), '08:34'), finished_at: at(d(-8), '17:05'), device: 'iPhone' })
  add('run_entries', { id: id('entry', 1), run_id: id('run', 1), kind: 'step_done', step_id: 'm-r-1', body: {}, recorded_at: at(d(-9), '09:15') })
  add('run_entries', { id: id('entry', 2), run_id: id('run', 1), kind: 'note', step_id: 'm-r-2', body: { text: 'Sorbitol stood 11 min, the phone rang.' }, recorded_at: at(d(-9), '09:30') })
  add('run_entries', { id: id('entry', 3), run_id: id('run', 1), kind: 'step_done', step_id: 'm-r-4', body: {}, recorded_at: at(d(-8), '15:40') })
  add('run_entries', { id: id('entry', 4), run_id: id('run', 1), kind: 'deviation', step_id: 'm-r-4', body: { text: 'Pulse ran 6 h 20 min: the incubator door was open for a fetch.' }, recorded_at: at(d(-8), '16:05') })
  // and one still going, started on the phone
  add('runs', { id: id('run', 2), protocol_version_id: id('pv', 'pcr1'), experiment_ref: id('experiment', 2), protocol_snapshot: { id: id('pv', 'pcr1'), name: 'Kelch13 PCR and gel', version_no: 1, modules: [] }, status: 'running', started_at: at(d(-1), '10:12'), finished_at: null, device: 'iPhone' })
  // A cloning run on the bench right now, so the gel's pour → load → run view
  // has something to show (V2.24.0).
  add('runs', { id: id('run', 3), protocol_version_id: id('pv', 'clone1'), experiment_ref: null, protocol_snapshot: { id: id('pv', 'clone1'), name: 'Clone GFP into pK13 (Gibson)', version_no: 1, modules: protocolClone(id('plasmid', 1), id('instrument', 1)) }, status: 'running', started_at: at(d(0), '09:05'), finished_at: null, device: 'Mac' })
  add('run_entries', { id: id('entry', 5), run_id: id('run', 2), kind: 'step_done', step_id: 'm-p-1', body: {}, recorded_at: at(d(-1), '10:35') })

  // ---------------------------------------------------------- plasmid and primers
  add('plasmids', {
    id: id('plasmid', 1),
    name: 'pK13-GFP',
    length: SEQ.length,
    sequence: SEQ,
    circular: true,
    source: 'Made in the lab, 2026',
    selection: 'Ampicillin',
    notes: 'Kelch13 propeller domain with a C-terminal GFP.',
    features: [
      { id: 'f-1', name: 'AmpR', kind: 'resistance', start: 120, end: 980, strand: 1, colour: '#8b5cf6', note: null },
      { id: 'f-2', name: 'ori', kind: 'origin', start: 1120, end: 1700, strand: 1, colour: '#10b981', note: null },
      { id: 'f-3', name: 'T7 promoter', kind: 'promoter', start: 1810, end: 1835, strand: 1, colour: '#3b82f6', note: null },
      { id: 'f-4', name: 'K13 propeller', kind: 'cds', start: 1860, end: 2600, strand: 1, colour: '#ff5000', note: 'Residues 440–726.' },
      { id: 'f-5', name: 'GFP', kind: 'cds', start: 2610, end: 3100, strand: 1, colour: '#f59e0b', note: null },
      { id: 'f-6', name: 'T7 terminator', kind: 'terminator', start: 3120, end: 3160, strand: 1, colour: '#6b7280', note: null },
    ],
    file_name: null,
    original_name: null,
    mime: null,
    bytes: null,
    project_ids: [id('project', 2)],
    archived_at: null,
    deleted_at: null,
  })
  const primer = (n: number, name: string, sequence: string, direction: 'fwd' | 'rev', purpose: string, binds: string | null) =>
    add('primers', { id: id('primer', n), name, sequence, direction, tm: null, binds, notes: null, plasmid_ids: [id('plasmid', 1)], purpose, modification: null, order_ref: null, stock_um: 100, location: 'Primer box 3', ordered_at: null, arrived_at: null, archived_at: null, deleted_at: null })
  primer(1, 'K13-prop-F', 'GCTTCAGGTGATGGAACAAGTG', 'fwd', 'pcr', 'K13 propeller, 5′')
  primer(2, 'K13-prop-R', 'TTCAACCTTAGCACCAGCTTCA', 'rev', 'pcr', 'K13 propeller, 3′')
  primer(3, 'GFP-seq-F', 'ATGGTGAGCAAGGGCGAGGA', 'fwd', 'sequencing', 'Start of GFP')

  // ---------------------------------------------------------- cultures
  add('culture_lines', { id: id('line', 1), name: '3D7 (reference)', organism: 'P. falciparum', strain: '3D7', parasite_line: 'falciparum', source: 'MR4', thawed_on: d(-34), project_id: id('project', 1), protocol_template_id: id('tmpl', 'thaw'), blood_every_days: 4, medium_every_days: 2, blood_lot: 'B-2026-41', blood_expires_on: d(16), medium_lot: 'RPMI-2026-19', medium_expires_on: d(40), haematocrit: 4, volume_ml: 10, target_parasitaemia: 0.5, max_parasitaemia: 8, status: 'active', lab_item_no: null, ended_on: null, notes: null, deleted_at: null })
  add('culture_lines', { id: id('line', 2), name: 'PF-2026-11', organism: 'P. falciparum', strain: 'Field isolate', parasite_line: 'falciparum', source: 'Kisumu, 2026', thawed_on: d(-12), project_id: id('project', 2), protocol_template_id: id('tmpl', 'thaw'), blood_every_days: 4, medium_every_days: 2, blood_lot: 'B-2026-41', blood_expires_on: d(16), medium_lot: 'RPMI-2026-19', medium_expires_on: d(40), haematocrit: 4, volume_ml: 10, target_parasitaemia: 0.4, max_parasitaemia: 6, status: 'active', lab_item_no: null, ended_on: null, notes: 'Slow after the thaw; picked up on day 6.', deleted_at: null })
  add('culture_lines', { id: id('line', 3), name: 'NF54 (frozen down)', organism: 'P. falciparum', strain: 'NF54', parasite_line: 'falciparum', source: 'MR4', thawed_on: d(-80), project_id: id('project', 3), protocol_template_id: null, blood_every_days: 4, medium_every_days: 2, blood_lot: null, blood_expires_on: null, medium_lot: null, medium_expires_on: null, haematocrit: 4, volume_ml: 10, target_parasitaemia: 0.5, max_parasitaemia: null, status: 'frozen', lab_item_no: 'LN2-04-112', ended_on: d(-20), notes: 'Six vials in tower 4.', deleted_at: null })

  let log = 0
  const counts: Record<string, [number, number][]> = {
    // day offset → parasitaemia, for a fortnight
    [id('line', 1)]: [[-13, 0.6], [-11, 1.9], [-9, 0.5], [-7, 1.7], [-5, 4.4], [-4, 0.5], [-2, 1.8], [0, 3.6]],
    [id('line', 2)]: [[-10, 0.2], [-8, 0.3], [-6, 0.9], [-4, 2.4], [-3, 0.4], [-1, 1.5]],
  }
  for (const [lineId, series] of Object.entries(counts)) {
    for (const [offset, value] of series) {
      log++
      add('culture_log', { id: id('log', log), line_id: lineId, at: at(d(offset), '09:40'), kind: 'count', parasitaemia: value, stage: offset % 2 === 0 ? 'Ring' : 'Late trophozoite', split_factor: null, carried_ml: null, total_ml: null, lot: null, note: null, deleted_at: null })
      if (value < 0.7 && offset < 0) {
        log++
        add('culture_log', { id: id('log', log), line_id: lineId, at: at(d(offset), '10:05'), kind: 'split', parasitaemia: null, stage: null, split_factor: 4, carried_ml: 2.5, total_ml: 10, lot: 'B-2026-41', note: null, deleted_at: null })
      }
    }
  }

  // ---------------------------------------------------------- instruments
  const instrument = (n: number, name: string, type: string, fields: Partial<Row> = {}) =>
    add('instruments', { id: id('instrument', n), name, type, manufacturer: null, model: null, serial: null, location: null, serviced_on: null, service_due: null, out_of_action: false, notes: null, deleted_at: null, ...fields })
  instrument(1, 'Thermocycler C1000', 'thermocycler', { manufacturer: 'Bio-Rad', model: 'C1000 Touch', serial: 'CT-04412', location: 'Molecular bay, bench 1', serviced_on: d(-150), service_due: d(30) })
  instrument(2, 'Gas incubator 1', 'incubator', { manufacturer: 'Binder', model: 'CB 170', serial: 'BI-99021', location: 'Culture room', serviced_on: d(-300), service_due: d(-12), notes: '5 % CO₂, 5 % O₂, 90 % N₂.' })
  instrument(3, 'Gas incubator 2', 'incubator', { manufacturer: 'Binder', model: 'CB 170', serial: 'BI-99022', location: 'Culture room' })
  instrument(4, 'Axio Observer 7', 'microscope', { manufacturer: 'Zeiss', model: 'Axio Observer 7', serial: 'ZS-3842', location: 'Microscopy room', service_due: d(95) })
  instrument(5, 'Plate reader', 'spectrophotometer', { manufacturer: 'BMG', model: 'CLARIOstar', serial: 'BM-1180', location: 'Molecular bay, bench 3', out_of_action: true, notes: 'Lamp replacement ordered.' })
  instrument(6, 'Benchtop centrifuge', 'centrifuge', { manufacturer: 'Eppendorf', model: '5424 R', serial: 'EP-77310', location: 'Molecular bay, bench 2' })

  // ---------------------------------------------------------- reagents
  const reagent = (key: string, name: string, category: string, fields: Partial<Record<string, unknown>> = {}) =>
    add('reagents', { id: id('reagent', key), name, category, supplier: null, catalogue_no: null, mw: null, formula: null, cas: null, storage: null, location: null, warn_days: 30, notes: null, deleted_at: null, ...fields })
  reagent('rpmi', 'RPMI 1640, complete', 'medium', { supplier: 'Gibco', catalogue_no: '31870-025', storage: '4 °C', location: 'Cold room, shelf 2' })
  reagent('q5', 'Q5 High-Fidelity polymerase', 'enzyme', { supplier: 'NEB', catalogue_no: 'M0491S', storage: '−20 °C', location: 'Freezer A, box 1' })
  reagent('dha', 'Dihydroartemisinin', 'chemical', { supplier: 'Sigma', catalogue_no: 'D7439', mw: 284.35, formula: 'C15H24O5', cas: '81496-82-4', storage: '−20 °C, dry', location: 'Freezer A, box 3', notes: 'Made up in DMSO at 10 mM.' })
  reagent('sorbitol', 'D-Sorbitol', 'chemical', { supplier: 'Sigma', catalogue_no: 'S1876', mw: 182.17, formula: 'C6H14O6', cas: '50-70-4', storage: 'Room temperature' })
  reagent('giemsa', 'Giemsa stain', 'chemical', { supplier: 'Merck', catalogue_no: '1.09204', storage: 'Room temperature, dark' })
  reagent('albumax', 'AlbuMAX II', 'biological', { supplier: 'Gibco', catalogue_no: '11021-029', storage: '4 °C' })
  reagent('blood', 'Human red blood cells, O+', 'biological', { storage: '4 °C', location: 'Cold room, blood box', notes: 'From the blood bank, washed on arrival.' })

  const lot = (n: number, reagentKey: string, lotNo: string, received: number, expires: number | null, status: string, opened: number | null = null) =>
    add('reagent_lots', { id: id('lot', n), reagent_id: id('reagent', reagentKey), lot_no: lotNo, supplier: null, received_on: d(received), opened_on: opened === null ? null : d(opened), expires_on: expires === null ? null : d(expires), use_within_days: null, status, amount: null, location: null, notes: null, deleted_at: null })
  lot(1, 'blood', 'B-2026-41', -14, 16, 'in_use', -14)
  lot(2, 'rpmi', 'RPMI-2026-19', -30, 40, 'in_use', -28)
  lot(3, 'q5', '10172901', -120, 11, 'in_use', -100)
  lot(4, 'dha', 'DHA-2025-03', -300, -4, 'in_use', -200)
  lot(5, 'giemsa', 'GM-2026-07', -60, 300, 'in_stock')

  // ---------------------------------------------------------- recipes (V2.26.0)
  const recipe = (key: string, name: string, kind: string, fields: Partial<Record<string, unknown>> = {}) =>
    add('recipes', {
      id: id('recipe', key),
      name,
      kind,
      tags: [],
      volume: 500,
      volume_unit: 'mL',
      components: [],
      diluent: 'Water',
      ph: null,
      sterilise: null,
      storage: null,
      shelf_life_days: null,
      prep_minutes: null,
      steps: null,
      source: null,
      notes: null,
      deleted_at: null,
      ...fields,
    })
  recipe('medium', 'Complete medium', 'medium', {
    tags: ['culture', 'falciparum'],
    diluent: 'RPMI 1640',
    sterilise: '0.22 µm filter',
    storage: '4 °C',
    shelf_life_days: 14,
    prep_minutes: 25,
    components: [
      { id: 'c1', name: 'AlbuMAX II', stock: 10, final: 0.5, unit: '%', amount: null, amountUnit: null, reagentId: id('reagent', 'albumax'), note: null },
      { id: 'c2', name: 'Hypoxanthine', stock: 50, final: 0.2, unit: 'mM', amount: null, amountUnit: null, reagentId: null, note: null },
      { id: 'c3', name: 'Gentamicin', stock: 50, final: 0.02, unit: 'mg/mL', amount: null, amountUnit: null, reagentId: null, note: null },
      { id: 'c4', name: 'NaHCO₃', stock: null, final: null, unit: null, amount: 2.1, amountUnit: 'g', reagentId: null, note: 'Added last, under the hood.' },
    ],
    steps: '## Method\n\n- Warm the RPMI to 37 °C.\n- Add the AlbuMAX, then the hypoxanthine and the gentamicin.\n- Add the NaHCO₃ last and filter straight away.\n- Label with the date; it keeps two weeks at 4 °C.',
  })
  recipe('sorbitol', '5 % sorbitol', 'solution', {
    tags: ['sync'],
    volume: 1,
    volume_unit: 'L',
    sterilise: '0.22 µm filter',
    storage: 'Room temperature',
    shelf_life_days: 90,
    prep_minutes: 15,
    components: [{ id: 'c1', name: 'D-Sorbitol', stock: null, final: null, unit: null, amount: 50, amountUnit: 'g', reagentId: id('reagent', 'sorbitol'), note: null }],
    steps: 'Dissolve in water, make up to a litre, filter.',
  })
  recipe('tae', 'TAE 50×', 'buffer', {
    tags: ['gel'],
    volume: 1,
    volume_unit: 'L',
    ph: '8.3',
    storage: 'Room temperature',
    shelf_life_days: 365,
    prep_minutes: 20,
    components: [
      { id: 'c1', name: 'Tris base', stock: null, final: null, unit: null, amount: 242, amountUnit: 'g', reagentId: null, note: null },
      { id: 'c2', name: 'Acetic acid, glacial', stock: null, final: null, unit: null, amount: 57.1, amountUnit: 'mL', reagentId: null, note: null },
      { id: 'c3', name: 'EDTA, 0.5 M pH 8', stock: 500, final: 50, unit: 'mM', amount: null, amountUnit: null, reagentId: null, note: null },
    ],
  })

  // ---------------------------------------------------------- calendar and to-dos
  const event = (n: number, title: string, day: string, time: string | null, minutes: number | null, kind: string, project: string | null, experiment: string | null = null, notes: string | null = null) =>
    add('calendar_events', { id: id('event', n), project_id: project, experiment_ref: experiment, kind, title, day, time, minutes, rrule: null, exdates: [], notes, deleted_at: null })
  event(1, 'Thaw PF-2026-17 and PF-2026-18', d(1), '09:00', 180, 'experiment', id('project', 1), id('experiment', 3))
  event(2, 'RSA on isolate PF-2026-12', d(3), '08:30', 240, 'experiment', id('project', 1), id('experiment', 6))
  event(3, 'Thermocycler C1000', d(2), '10:00', 120, 'booking', id('project', 2), id('experiment', 2), 'Block A.')
  event(4, 'Lab meeting', d(2), '15:00', 60, 'event', null)
  event(5, 'Feed cultures', today, '09:30', 45, 'culture', id('project', 1))
  event(6, 'Giemsa smears for the conversion run', d(4), '11:00', 90, 'experiment', id('project', 3), id('experiment', 4))
  event(7, 'Order blood for next month', d(5), null, null, 'reminder', null)
  event(8, 'Microscope room', d(4), '13:00', 120, 'booking', id('project', 3))

  const task = (n: number, title: string, project: string | null, due: string | null, done = false, doneAt: string | null = null, notes: string | null = null) =>
    add('tasks', { id: id('task', n), project_id: project, experiment_ref: null, title, due, done, done_at: doneAt, notes, deleted_at: null })
  task(1, 'Count 3D7 and split if over 3 %', id('project', 1), today)
  task(2, 'Photograph yesterday’s gel', id('project', 2), today)
  task(3, 'Dilute the K13 primers to 10 µM', id('project', 2), d(1))
  task(4, 'Write up the RSA result for PF-2026-11', id('project', 2), d(2))
  task(5, 'Book the plate reader for next week', id('project', 3), d(3))
  task(6, 'Make fresh 12 % NaCl', id('project', 1), today, true, at(today, '08:50'))
  task(7, 'Collect the new DHA vial from stores', id('project', 1), d(-1), true, at(d(-1), '14:10'))

  // ---------------------------------------------------------- notes
  const note = (n: number, title: string, body: string, category: string, project: string | null, tags: string[], edited: string, pinned = false) =>
    add('notes', { id: id('note', n), title, body, category, project_id: project, experiment_ref: null, task_ref: null, tags, pinned, due: null, edited_at: edited, deleted_at: null })
  note(1, 'Why the 58 °C lane has a second band', 'Most likely the primers sitting on the paralogue. Worth raising the annealing temperature rather than redesigning: the 62 °C lane is already clean.\n\nIf it comes back, order K13-prop-F2 with two extra bases at the 3′ end.', 'Idea', id('project', 2), ['pcr', 'kelch13'], at(d(-1), '17:40'), true)
  note(2, 'RSA survival, 2026 isolates so far', 'PF-2026-11 · 4.1 %\nPF-2026-09 · 0.8 %\n3D7 control · 0.3 %\n\nAnything over 1 % goes on the list for sequencing.', 'Result', id('project', 1), ['rsa'], at(d(-7), '16:45'))
  note(3, 'Lab meeting, Tuesday', 'Ana is presenting the conversion data. Bring the growth curves for both field isolates, and ask about the second gas cylinder.', 'Meeting', null, [], at(d(-2), '09:05'))
  note(4, 'Giemsa staining that actually works', '10 % Giemsa, 12 min, in buffered water at pH 7.2. Anything stronger and the rings close up.', 'Method', null, ['microscopy'], at(d(-20), '11:30'))

  // ---------------------------------------------------------- storage
  const unit = (n: number, name: string, kind: string, location: string) =>
    add('storage_units', { id: id('unit', n), name, kind, location, notes: null, deleted_at: null })
  unit(1, 'F3', 'freezer_minus80', 'Cold room')
  unit(2, 'Fridge 2', 'fridge', 'Main lab')

  const sbox = (n: number, unitNo: number, name: string, rows: number, cols: number, place: string | null) =>
    add('sample_boxes', { id: id('box', n), unit_id: id('unit', unitNo), name, rows, cols, place, notes: null, deleted_at: null })
  sbox(1, 1, 'Isolates 2026', 9, 9, 'Rack 2, shelf 3')
  sbox(2, 1, 'gDNA', 9, 9, 'Rack 1, shelf 1')
  sbox(3, 2, 'Plasmid preps', 5, 5, 'Door shelf')

  const sample = (n: number, number: number, name: string, kind: string, boxNo: number | null, position: string | null, project: string | null, ownRef: string | null, stored: string) =>
    add('samples', {
      id: id('sample', n), number, own_ref: ownRef, name, kind,
      box_id: boxNo ? id('box', boxNo) : null, position, stored_on: stored,
      owner_name: 'Paul', project_id: project, experiment_ref: null, notes: null, deleted_at: null,
    })
  const isolates = ['PF-2026-09', 'PF-2026-11', 'PF-2026-12', 'PF-2026-15', 'PF-2026-17', 'PF-2026-18', 'PF-2026-21', 'PF-2026-24', 'PF-2026-26', 'PF-2026-30', 'PF-2026-31', 'PF-2026-33']
  isolates.forEach((ref, i) => {
    const row = String.fromCharCode(65 + Math.floor(i / 9))
    sample(i + 1, i + 1, `${ref} ring stages`, 'parasite', 1, `${row}${(i % 9) + 1}`, id('project', 1), ref, d(-30 + i))
  })
  const gdna = ['3D7', 'Dd2', 'PF-2026-09', 'PF-2026-11', 'PF-2026-12', 'PF-2026-17']
  gdna.forEach((ref, i) => sample(20 + i, 13 + i, `${ref} gDNA`, 'dna', 2, `A${i + 1}`, id('project', 2), null, d(-18 + i)))
  sample(30, 19, 'pK13-GFP midiprep', 'plasmid', 3, 'A1', id('project', 2), 'pK13-GFP', d(-12))
  sample(31, 20, 'pK13-GFP glycerol stock', 'bacteria', 3, 'B2', id('project', 2), null, d(-12))
  sample(32, 21, 'Gel-purified K13 insert', 'dna', 3, 'C3', id('project', 2), null, d(-4))
  sample(33, 22, 'Second RSA supernatant', 'protein', null, null, id('project', 1), null, d(-1))

  // ---------------------------------------------------------- mouse house
  const cage = (n: number, name: string | null, location: string) =>
    add('mouse_cages', { id: id('cage', n), number: n, name, location, closed_on: null, notes: null, deleted_at: null })
  for (let i = 1; i <= 5; i++) cage(i, i === 1 ? 'Breeding' : null, `Rack ${i <= 3 ? 2 : 3}, shelf ${((i - 1) % 3) + 1}`)

  const mouseIn = (n: number, cageNo: number | null, mark: number | null, fur: string, sex: string, bornDays: number, fields: Partial<Row> = {}) =>
    add('mice', {
      id: id('mouse', n), number: n, lab_no: String(30 + n), marking_scheme: 'tail', marking: mark, ear_tag: null,
      sex, born_on: d(-bornDays), arrived_on: null, strain: 'C57BL/6J', line: null, genotype: 'WT', fur,
      mother_id: null, father_id: null, litter: `L-0${40 + (n % 3)}`, cage_id: cageNo ? id('cage', cageNo) : null,
      status: 'active', experiment_ref: null, responsible: 'Paul', features: null, notes: null, deleted_at: null, ...fields,
    })
  const furs = ['black', 'black', 'brown', 'white', 'white', 'brown']
  let mouseNo = 0
  for (let c = 1; c <= 5; c++) {
    const many = c === 4 ? 1 : 3
    for (let k = 1; k <= many; k++) {
      mouseNo++
      mouseIn(mouseNo, c, k, furs[mouseNo % furs.length], mouseNo % 3 === 0 ? 'male' : 'female', 70 + mouseNo)
      add('mouse_events', { id: id('mouse-event', mouseNo), mouse_id: id('mouse', mouseNo), kind: 'added', text: `Added to C-${String(c).padStart(3, '0')}`, from_cage: null, to_cage: id('cage', c), experiment_ref: null, at: at(d(-40 + mouseNo), '09:30') })
    }
  }

  // Six of them are on a study (V2.M2.0): infected five days ago, counted
  // daily, bled every other day. One has run past the endpoint, and one that
  // was discarded keeps its log.
  const infected = d(-5)
  const study = [
    { n: 4, group: 'Treated', counts: [0.2, 0.4, 0.5, 0.6, 0.7] },
    { n: 5, group: 'Treated', counts: [0.3, 0.4, 0.4, 0.5, 0.6] },
    { n: 6, group: 'Treated', counts: [0.2, 0.3, 0.4, 0.4, 0.5] },
    { n: 8, group: 'Vehicle', counts: [0.3, 0.9, 2.6, 7.4, 18.5] },
    { n: 9, group: 'Vehicle', counts: [0.2, 0.7, 2.1, 6.0, 14.8] },
    { n: 10, group: 'Vehicle', counts: [0.3, 1.0, 3.1, 9.2, 23.4] },
  ]
  let readingNo = 0
  for (const { n, group, counts } of study) {
    const mouse = id('mouse', n)
    if (!out.some((r) => r.kind === 'mice' && r.row.id === mouse)) continue
    const was = out.find((r) => r.kind === 'mice' && r.row.id === mouse)!
    was.row.status = 'study'
    was.row.experiment_ref = id('experiment', 7)
    was.row.study_group = group
    was.row.infected_on = infected
    was.row.infecting_parasite = 'P. berghei ANKA'
    was.row.cell_line = 'ANKA-GFP'
    was.row.transfected = true
    counts.forEach((value, i) => {
      readingNo++
      add('mouse_readings', {
        id: id('reading', readingNo), mouse_id: mouse, kind: 'parasitaemia', parasitaemia: value,
        stage: 'rings', volume_ul: i % 2 === 0 ? 5 : null, weight_g: null, note: null,
        experiment_ref: id('experiment', 7), at: at(d(-4 + i), '09:20'),
      })
    })
    readingNo++
    add('mouse_readings', {
      id: id('reading', readingNo), mouse_id: mouse, kind: 'bleed', parasitaemia: null, stage: null,
      volume_ul: 20, weight_g: null, note: 'Tail bleed for the smear', experiment_ref: id('experiment', 7), at: at(d(-2), '09:25'),
    })
    add('mouse_events', {
      id: id('mouse-event', 100 + n), mouse_id: mouse, kind: 'experiment',
      text: `Put on the study, group ${group}, infected on ${infected} with P. berghei ANKA`,
      from_cage: null, to_cage: null, experiment_ref: id('experiment', 7), at: at(infected, '09:00'),
    })
  }
  // One animal that reached the endpoint and was taken off the study.
  const discarded = out.find((r) => r.kind === 'mice' && r.row.id === id('mouse', 11))
  if (discarded) {
    discarded.row.status = 'left'
    discarded.row.cage_id = null
    discarded.row.infected_on = d(-12)
    discarded.row.infecting_parasite = 'P. berghei ANKA'
    add('mouse_discards', {
      id: id('discard', 1), mouse_id: id('mouse', 11), at: at(d(-6), '11:40'), happened_on: d(-6),
      reason: 'Parasitaemia above the endpoint of 20 %', method: 'Schedule 1, cervical dislocation after anaesthesia',
      carried_out_by: 'Paul', approval_ref: 'PPL 70/1234', witness: 'Amith', carcass: 'Facility incinerator run of that day',
      notes: null, corrects: null,
    })
    add('mouse_events', {
      id: id('mouse-event', 111), mouse_id: id('mouse', 11), kind: 'left',
      text: `Discarded on ${d(-6)}: parasitaemia above the endpoint of 20 % (Schedule 1, cervical dislocation after anaesthesia)`,
      from_cage: null, to_cage: null, experiment_ref: null, at: at(d(-6), '11:40'),
    })
  }

  // ---------------------------------------------------------- papers
  for (const { kind, row } of demoPapers((n) => at(d(-n), '10:15'))) add(kind, row)

  return out
}
