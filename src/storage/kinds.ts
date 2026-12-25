// The record kinds that sync between devices, and who may write them.
//
// Mac folder is the master: it authors protocols, projects, calendar and
// to-dos. The phone is a run-time view: it reads those, can tick off to-dos,
// edit calendar entries and write notes, and logs runs. Runs and run entries flow up from
// the phone, and the Mac writes them into the folder.

export const KINDS = ['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries', 'calendar_events', 'tasks', 'notes', 'attachments', 'culture_lines', 'culture_log', 'plasmids', 'primers', 'reagents', 'reagent_lots', 'recipes', 'storage_units', 'sample_boxes', 'samples', 'sample_events', 'mouse_cages', 'mice', 'mouse_events', 'mouse_readings', 'mouse_discards', 'instruments', 'user_settings', 'papers', 'paper_folders', 'paper_marks', 'paper_settings'] as const
export type Kind = (typeof KINDS)[number]

export interface KindRule {
  /** How writes are sent: upsert (last writer wins) or insert (append-only). */
  write: 'upsert' | 'insert'
  /** May the phone (no folder) create or change these? */
  phoneWritable: boolean
  /** Authored in the Mac folder: files there are imported and published. */
  folderAuthored: boolean
  /**
   * Sent to the cloud at all? Attachments are not: the files and their
   * records stay in the Mac folder, so nothing about an image or a document
   * takes space in Supabase. Missing means yes.
   */
  cloud?: false
}

export const RULES: Record<Kind, KindRule> = {
  projects: { write: 'upsert', phoneWritable: false, folderAuthored: true },
  experiments: { write: 'upsert', phoneWritable: false, folderAuthored: true },
  protocol_versions: { write: 'upsert', phoneWritable: false, folderAuthored: true },
  runs: { write: 'upsert', phoneWritable: true, folderAuthored: false },
  run_entries: { write: 'insert', phoneWritable: true, folderAuthored: false },
  calendar_events: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  tasks: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  notes: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // Images and documents, and the records that describe them, live only in
  // the Mac folder. The phone says they are on the desktop.
  attachments: { write: 'upsert', phoneWritable: false, folderAuthored: true, cloud: false },
  // Cultures are tended at the bench: either device may log a count or set up a line.
  culture_lines: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  culture_log: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // A new bottle is opened at the bench, so the phone may add or update a lot (and the reagent it belongs to).
  reagents: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  reagent_lots: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // The recipe book (V2.26.0): media, buffers and solutions you make
  // yourself. Corrected at the bench as often as at the desk, so the phone
  // may write one too.
  recipes: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // The plasmid and primer repository is written up at the desk, and a map
  // file only ever lives in the folder, so the phone reads it and no more.
  plasmids: { write: 'upsert', phoneWritable: false, folderAuthored: true },
  primers: { write: 'upsert', phoneWritable: false, folderAuthored: true },
  // Personal storage (V2.13.0): freezers, the boxes in them and the samples
  // in the boxes. A tube is taken out and put back at the bench, so the phone
  // may write all three.
  storage_units: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  sample_boxes: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  samples: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // A tube's history (V2.16.0). Only ever added to, like run entries: a
  // history that can be rewritten is not a history.
  sample_events: { write: 'insert', phoneWritable: true, folderAuthored: true },
  // The Mouse House (V2.M1.0): the cages, the mice in them, and what has
  // happened to each. Mice are moved and looked over in the animal room, so
  // the phone may write them; a mouse's history is only ever added to.
  mouse_cages: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  mice: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  mouse_events: { write: 'insert', phoneWritable: true, folderAuthored: true },
  // What was measured and what became of a mouse (V2.M2.0). Counts and bleeds
  // are written in the animal room, and neither list is ever rewritten: a
  // correction to the discard log is a new line pointing at the old one.
  mouse_readings: { write: 'insert', phoneWritable: true, folderAuthored: true },
  mouse_discards: { write: 'insert', phoneWritable: true, folderAuthored: true },
  // The machines in the lab (V2.20.0). A machine is taken out of action at
  // the bench, so the phone may write them too.
  instruments: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // Settings that belong to you rather than to one device (working hours), so
  // the phone and the computer plan with the same ones. Either may change them.
  user_settings: { write: 'upsert', phoneWritable: true, folderAuthored: true },
  // The paper library (V2.31.0) stays on the computer, by Paul's decision:
  // the PDFs, the entries, the folders and the annotations are all in the
  // folder and none of it goes to the cloud, not even a title. Its settings
  // are in the folder too, so the label names travel with the annotations.
  papers: { write: 'upsert', phoneWritable: false, folderAuthored: true, cloud: false },
  paper_folders: { write: 'upsert', phoneWritable: false, folderAuthored: true, cloud: false },
  paper_marks: { write: 'upsert', phoneWritable: false, folderAuthored: true, cloud: false },
  paper_settings: { write: 'upsert', phoneWritable: false, folderAuthored: true, cloud: false },
}

/** The kinds that go to Supabase. */
export const CLOUD_KINDS: readonly Kind[] = KINDS.filter((k) => RULES[k].cloud !== false)
export const inCloud = (kind: Kind) => RULES[kind].cloud !== false

/** Columns the server owns. They are never sent up. */
export const SERVER_COLUMNS = ['owner', 'created_at', 'updated_at', 'lab_id', 'added_by', 'changed_by'] as const

/**
 * What only the server fills in (V2.35.0), but the app shows and your folder
 * keeps: who witnessed an experiment, and whose project it was. Never sent.
 */
const HELD: Partial<Record<Kind, readonly string[]>> = { experiments: ['witnesses'], projects: ['handed_from'] }

/** The row as it may be sent. */
export function withoutHeld(kind: Kind, row: Row): Row {
  const out = { ...row }
  for (const k of HELD[kind] ?? []) delete out[k]
  return out
}
/** A row being saved, with what the server filled in as it was. */
export function keepHeld(kind: Kind, row: Row, before: Row | undefined): Row {
  const out = withoutHeld(kind, row)
  for (const k of HELD[kind] ?? []) if (before && k in before) out[k] = before[k]
  return out
}

/** The kinds that can be in a lab's library (V2.32.0), parents before what hangs off them. */
export const LAB_KINDS = ['protocol_versions', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines', 'culture_log'] as const satisfies readonly Kind[]
export type LabKind = (typeof LAB_KINDS)[number]
export const isLabKind = (kind: Kind): kind is LabKind => (LAB_KINDS as readonly Kind[]).includes(kind)

/** The kinds that can reach somebody through a share (V2.34.0), parents before what hangs off them. */
export const SHARED_KINDS = ['projects', 'experiments', 'protocol_versions', 'plasmids', 'primers', 'runs', 'run_entries', 'notes', 'tasks', 'calendar_events'] as const satisfies readonly Kind[]

export type Row = Record<string, unknown> & { id: string }

export function stripServerColumns(row: Record<string, unknown>): Row {
  const out: Record<string, unknown> = { ...row }
  for (const c of SERVER_COLUMNS) delete out[c]
  return out as Row
}
