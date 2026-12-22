import type { Kind, Row } from '../storage/kinds'

// The Archive (V2.29.0): one screen with a section per kind of record, so
// everything you have taken out of the way is in one place rather than spread
// over the screen each kind lives on.
//
// Two things end up here, and they are different on purpose:
//
//   archived  deliberately put away and still yours to read: a protocol, a
//             plasmid, a primer, a recipe. It carries archived_at.
//   retired   deleted in the ordinary way, which never removes a row,
//             because the other device has to learn of it. It carries
//             deleted_at.
//
// Both can be put back; both can be deleted for good, which only this screen
// offers, so nothing is ever one click from gone.

export type ArchiveState = 'archived' | 'retired'

export interface ArchiveEntry {
  /** The record's own id. */
  id: string
  kind: Kind
  title: string
  /** One line under the title: what it was. */
  detail: string
  state: ArchiveState
  /** When it was put away, ISO. */
  when: string | null
  /** Where the record can be read, when it still has a page. */
  to?: string
  /** The row itself, for putting it back. */
  row: Row
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Is this row in the archive, and how did it get there? */
export function archiveStateOf(row: Row): ArchiveState | null {
  if (str(row.deleted_at)) return 'retired'
  if (str(row.archived_at)) return 'archived'
  return null
}

/**
 * The row put back where it came from: archived_at and deleted_at cleared.
 * Nothing else about it is touched, so a restored record is exactly the one
 * that was put away.
 */
export function restoredRow(row: Row): Row {
  const out: Row = { ...row, deleted_at: null }
  if ('archived_at' in row) out.archived_at = null
  return out
}

/** Newest first: what you put away last is what you are most likely looking for. */
export const byNewest = (a: ArchiveEntry, b: ArchiveEntry) => (b.when ?? '').localeCompare(a.when ?? '') || a.title.localeCompare(b.title)

/** Builds the entries of one kind from its cached rows, retired ones included. */
export function entriesOf(
  kind: Kind,
  rows: Row[],
  describe: (row: Row) => { title: string; detail: string; to?: string },
): ArchiveEntry[] {
  const out: ArchiveEntry[] = []
  for (const row of rows) {
    const state = archiveStateOf(row)
    if (!state) continue
    const { title, detail, to } = describe(row)
    out.push({ id: String(row.id), kind, title: title || 'Unnamed', detail, state, when: str(row.deleted_at) ?? str(row.archived_at), to, row })
  }
  return out.sort(byNewest)
}

/** "2 archived, 1 deleted" under a section heading. */
export function countText(entries: ArchiveEntry[]): string {
  const archived = entries.filter((e) => e.state === 'archived').length
  const retired = entries.length - archived
  return [archived ? `${archived} archived` : null, retired ? `${retired} deleted` : null].filter(Boolean).join(', ')
}
