import { cloneModule, MODULE_SCHEMA_VERSION, readModules, type Module } from './modules'

// A protocol template is every version sharing one template_id. Each version
// is one file in the folder (protocols/<id>.json) and one row in Supabase.
//
//   draft   editable in the builder on the Mac
//   locked  frozen for good (the server refuses changes); runs start from it
//
// Editing a locked protocol makes a new draft version, so a run's record of
// what was done never changes underneath it. Folder and tags are filing, not
// content: they can change on every version.

export interface ProtocolVersion {
  id: string
  template_id: string
  version_no: number
  name: string
  folder: string | null
  tags: string[]
  modules: Module[]
  schema_version: number
  locked: boolean
  /** In the archive since then. Missing on rows from before the archive existed. */
  archived_at?: string | null
  deleted_at?: string | null
}

export interface Template {
  templateId: string
  /** Highest version number (draft or locked). */
  latest: ProtocolVersion
  /** Highest locked version, the one runs start from. */
  runnable: ProtocolVersion | null
  /** The open draft, if any. Always the latest. */
  draft: ProtocolVersion | null
  versions: ProtocolVersion[]
  /** In the archive: out of the library and the pickers until restored or deleted. */
  archived: boolean
}

export function toVersion(data: Record<string, unknown>): ProtocolVersion {
  return {
    id: String(data.id),
    template_id: String(data.template_id ?? data.id),
    version_no: Number(data.version_no ?? 1),
    name: String(data.name ?? 'Untitled protocol'),
    folder: normaliseFolder(data.folder as string | null),
    tags: Array.isArray(data.tags) ? (data.tags as unknown[]).map(String) : [],
    modules: readModules(data.modules),
    schema_version: Number(data.schema_version ?? MODULE_SCHEMA_VERSION),
    locked: data.locked === true,
    // Only carried when the row has it, so a save never names a column the
    // server may not have yet (the archive migration).
    ...(data.archived_at !== undefined ? { archived_at: (data.archived_at as string | null) ?? null } : {}),
    deleted_at: (data.deleted_at as string | null | undefined) ?? null,
  }
}

/** "Cloning / PCR " → "Cloning/PCR". Empty → null. */
export function normaliseFolder(folder: string | null | undefined): string | null {
  if (!folder) return null
  const parts = folder
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)
  return parts.length ? parts.join('/') : null
}

/** "PCR, cloning , ,Q5" → ["pcr", "cloning", "q5"], de-duplicated. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))]
}

export function groupTemplates(versions: ProtocolVersion[]): Template[] {
  const by = new Map<string, ProtocolVersion[]>()
  for (const v of versions) {
    if (v.deleted_at) continue
    by.set(v.template_id, [...(by.get(v.template_id) ?? []), v])
  }
  const out: Template[] = []
  for (const [templateId, list] of by) {
    list.sort((a, b) => a.version_no - b.version_no)
    const latest = list[list.length - 1]
    const locked = list.filter((v) => v.locked)
    out.push({
      templateId,
      latest,
      runnable: locked[locked.length - 1] ?? null,
      draft: latest.locked ? null : latest,
      versions: list,
      archived: !!latest.archived_at,
    })
  }
  return out.sort((a, b) => a.latest.name.localeCompare(b.latest.name, 'en', { sensitivity: 'base' }))
}

export function newProtocol(name: string, folder: string | null, newId: () => string = () => crypto.randomUUID()): ProtocolVersion {
  const id = newId()
  return { id, template_id: newId(), version_no: 1, name: name.trim() || 'Untitled protocol', folder: normaliseFolder(folder), tags: [], modules: [], schema_version: MODULE_SCHEMA_VERSION, locked: false }
}

/** A new draft copied from the latest version. Refuses if a draft is already open. */
/**
 * A separate protocol that starts as a copy: a new template, back at v1 and
 * unlocked, with fresh module ids so editing it never touches the original.
 * For variants — "the same thing but with the longer digest".
 */
export function duplicateProtocol(from: ProtocolVersion, name?: string, newId: () => string = () => crypto.randomUUID()): ProtocolVersion {
  return {
    ...structuredClone(from),
    id: newId(),
    template_id: newId(),
    version_no: 1,
    locked: false,
    deleted_at: null,
    ...(from.archived_at !== undefined ? { archived_at: null } : {}),
    name: (name ?? `${from.name} (copy)`).trim() || `${from.name} (copy)`,
    modules: from.modules.map((m) => cloneModule(m)),
  }
}

export function nextDraft(t: Template, newId: () => string = () => crypto.randomUUID()): ProtocolVersion {
  if (t.draft) throw new Error('This protocol already has a draft')
  const from = t.latest
  return { ...structuredClone(from), id: newId(), version_no: from.version_no + 1, locked: false, deleted_at: null }
}

/** Every folder path in use, including parents ("A/B" gives "A" and "A/B"), sorted. */
export function allFolders(templates: Template[]): string[] {
  const set = new Set<string>()
  for (const t of templates) {
    const f = t.latest.folder
    if (!f) continue
    const parts = f.split('/')
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join('/'))
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
}

export function allTags(templates: Template[]): string[] {
  return [...new Set(templates.flatMap((t) => t.latest.tags))].sort()
}

export interface TemplateFilter {
  /** null = all; '' = not in a folder; otherwise this folder and its subfolders. */
  folder: string | null
  tags: string[]
  search: string
  /** 'ready' = has a locked version to run; 'draft' = has an open draft. */
  state?: TemplateState
}

export type TemplateState = 'all' | 'ready' | 'draft'
export type TemplateSort = 'name' | 'folder' | 'steps' | 'state'

export const TEMPLATE_SORTS: { id: TemplateSort; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'folder', label: 'Folder' },
  { id: 'steps', label: 'Length' },
  { id: 'state', label: 'Ready to run' },
]

/** Sorted for the library. Name is always the tie-break, so the order is stable. */
export function sortTemplates(templates: Template[], sort: TemplateSort): Template[] {
  const name = (t: Template) => t.latest.name
  const byName = (a: Template, b: Template) => name(a).localeCompare(name(b), 'en', { sensitivity: 'base' })
  const rank = (t: Template) => (t.runnable ? 0 : 1)
  const out = templates.slice()
  switch (sort) {
    case 'name':
      return out.sort(byName)
    case 'folder':
      // Protocols not filed anywhere go last, whatever a folder is called.
      return out.sort((a, b) => {
        const f = (t: Template) => t.latest.folder
        if (!f(a) !== !f(b)) return f(a) ? -1 : 1
        return (f(a) ?? '').localeCompare(f(b) ?? '', 'en', { sensitivity: 'base' }) || byName(a, b)
      })
    case 'steps':
      return out.sort((a, b) => b.latest.modules.length - a.latest.modules.length || byName(a, b))
    case 'state':
      return out.sort((a, b) => rank(a) - rank(b) || byName(a, b))
  }
}

export function filterTemplates(templates: Template[], f: TemplateFilter): Template[] {
  const q = f.search.trim().toLowerCase()
  return templates.filter((t) => {
    const v = t.latest
    if (f.folder === '' && v.folder) return false
    if (f.folder && !(v.folder === f.folder || v.folder?.startsWith(f.folder + '/'))) return false
    if (f.tags.length && !f.tags.every((tag) => v.tags.includes(tag))) return false
    if (f.state === 'ready' && !t.runnable) return false
    if (f.state === 'draft' && !t.draft) return false
    if (q && !`${v.name} ${v.folder ?? ''} ${v.tags.join(' ')}`.toLowerCase().includes(q)) return false
    return true
  })
}

/** Row to save: only columns that exist in the protocol_versions table. */
export function versionRow(v: ProtocolVersion): Record<string, unknown> & { id: string } {
  return {
    id: v.id,
    template_id: v.template_id,
    version_no: v.version_no,
    name: v.name,
    folder: v.folder,
    tags: v.tags,
    modules: v.modules,
    schema_version: v.schema_version,
    locked: v.locked,
    ...(v.archived_at !== undefined ? { archived_at: v.archived_at } : {}),
    deleted_at: v.deleted_at ?? null,
  }
}

// ------------------------------------------------------------------ archive

/** Every version of a template, moved to the archive (or back with `when` = null). */
export function archiveTemplate(t: Template, when: string | null): ProtocolVersion[] {
  return t.versions.map((v) => ({ ...v, archived_at: when }))
}

/** The library and the pickers: templates not in the archive. */
export const inLibrary = (templates: Template[]) => templates.filter((t) => !t.archived)

/**
 * How to delete an archived template for good. A version a run started from
 * is retired (kept as a hidden row, because the run points at it); every
 * other version is removed outright.
 */
export function planDelete(t: Template, usedVersionIds: Set<string>): { purge: string[]; retire: ProtocolVersion[] } {
  return {
    purge: t.versions.filter((v) => !usedVersionIds.has(v.id)).map((v) => v.id),
    retire: t.versions.filter((v) => usedVersionIds.has(v.id)),
  }
}
