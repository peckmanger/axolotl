// Attachments: the images and scans an experiment produces. The files
// themselves live only in the Mac folder (attachments/files), because a blot
// is megabytes and the phone is a run-time view. What syncs is this record,
// so the phone can show that a file exists, and the annotations, which are
// kept beside the image rather than drawn into it: the original file is never
// touched, and a label can be moved or corrected afterwards.

export type AttachmentKind = 'blot' | 'gel' | 'plate' | 'image' | 'file'

export const ATTACHMENT_KINDS: { id: AttachmentKind; label: string; hint: string }[] = [
  { id: 'blot', label: 'Western blot', hint: 'Lanes, bands and a ladder' },
  { id: 'gel', label: 'Agarose gel', hint: 'Lanes, bands and a ladder' },
  { id: 'plate', label: 'Agar plate', hint: 'Counts and regions' },
  { id: 'image', label: 'Image', hint: 'Labels and regions' },
  { id: 'file', label: 'Other file', hint: 'No annotation' },
]

/**
 * One mark on an image, in fractions of the image's width and height, so it
 * stays where it belongs however the image is shown.
 *
 *   lane    a vertical line with a label at the top (blots and gels)
 *   band    a box around a band, labelled with what it is or its size
 *   marker  a horizontal line, labelled with the ladder's size at that height
 *   count   a point, labelled with a number of colonies
 *   label   a point with a note
 *   region  a box with a note
 */
export type MarkType = 'lane' | 'band' | 'marker' | 'count' | 'label' | 'region'

export interface Mark {
  id: string
  type: MarkType
  /** 0–1 from the left and the top. */
  x: number
  y: number
  /** 0–1, for the box types. */
  w?: number
  h?: number
  text: string
}

export interface Attachment {
  id: string
  experiment_ref: string
  project_id: string | null
  /** The name in the folder: code, date, number, then the original name. */
  file_name: string
  original_name: string
  mime: string
  bytes: number
  kind: AttachmentKind
  caption: string | null
  marks: Mark[]
  added_at: string
  deleted_at?: string | null
}

/** Which marks make sense on which kind of picture. */
export const MARKS_FOR: Record<AttachmentKind, MarkType[]> = {
  blot: ['lane', 'band', 'marker'],
  gel: ['lane', 'band', 'marker'],
  plate: ['count', 'region'],
  image: ['label', 'region'],
  file: [],
}

export const MARK_LABELS: Record<MarkType, string> = {
  lane: 'Lane',
  band: 'Band',
  marker: 'Ladder',
  count: 'Count',
  label: 'Label',
  region: 'Region',
}

export const isBoxMark = (t: MarkType) => t === 'band' || t === 'region'

const str = (v: unknown) => (v == null ? '' : String(v))
const opt = (v: unknown) => (v == null || v === '' ? null : String(v))
const frac = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0))

export function toAttachment(d: Record<string, unknown>): Attachment {
  const kinds = ATTACHMENT_KINDS.map((k) => k.id) as string[]
  return {
    id: str(d.id),
    experiment_ref: str(d.experiment_ref),
    project_id: opt(d.project_id),
    file_name: str(d.file_name),
    original_name: str(d.original_name),
    mime: str(d.mime),
    bytes: Number(d.bytes) || 0,
    kind: kinds.includes(str(d.kind)) ? (d.kind as AttachmentKind) : 'file',
    caption: opt(d.caption),
    marks: Array.isArray(d.marks) ? (d.marks as Record<string, unknown>[]).map(toMark) : [],
    added_at: str(d.added_at) || new Date(0).toISOString(),
    deleted_at: opt(d.deleted_at),
  }
}

function toMark(d: Record<string, unknown>): Mark {
  const types: MarkType[] = ['lane', 'band', 'marker', 'count', 'label', 'region']
  const type = types.includes(d.type as MarkType) ? (d.type as MarkType) : 'label'
  return {
    id: str(d.id) || crypto.randomUUID(),
    type,
    x: frac(d.x),
    y: frac(d.y),
    ...(isBoxMark(type) ? { w: frac(d.w ?? 0.1), h: frac(d.h ?? 0.08) } : {}),
    text: str(d.text),
  }
}

export function attachmentRow(a: Attachment): Record<string, unknown> & { id: string } {
  return {
    id: a.id,
    experiment_ref: a.experiment_ref,
    project_id: a.project_id,
    file_name: a.file_name,
    original_name: a.original_name,
    mime: a.mime,
    bytes: a.bytes,
    kind: a.kind,
    caption: a.caption,
    marks: a.marks,
    added_at: a.added_at,
    deleted_at: a.deleted_at ?? null,
  }
}

/** Where the file sits in the folder. */
export const attachmentPath = (a: Pick<Attachment, 'file_name'>) => `attachments/files/${a.file_name}`

/** What a dropped file is probably a picture of, from its name. */
export function guessKind(name: string): AttachmentKind {
  const n = name.toLowerCase()
  if (/blot|western|wb[-_.]/.test(n)) return 'blot'
  if (/gel|agarose|electro/.test(n)) return 'gel'
  if (/plate|colony|colonies|agar|lb[-_.]/.test(n)) return 'plate'
  if (/\.(png|jpe?g|webp|heics?|heif|gif|tiff?)$/.test(n)) return 'image'
  return 'file'
}

/**
 * The name the file is kept under: the experiment's code, the date, a number
 * that counts up within that experiment, and then the original name, so the
 * file is still recognisable in Finder.
 *
 *   0001-0000-0002-20261130-003-blot-raw.png
 */
export function attachmentName(code: string, day: string, n: number, original: string): string {
  const dot = original.lastIndexOf('.')
  const ext = (dot > 0 ? original.slice(dot + 1) : '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const stem = (dot > 0 ? original.slice(0, dot) : original)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  const parts = [code.replace(/[^0-9A-Za-z-]/g, ''), day.replace(/-/g, ''), String(n).padStart(3, '0'), stem || 'file']
  return `${parts.join('-')}${ext ? `.${ext}` : ''}`
}

/** The next upload number for an experiment: one more than the highest used. */
export function nextUploadNumber(existing: Attachment[]): number {
  const used = existing.map((a) => Number(/-(\d{3})-/.exec(a.file_name)?.[1] ?? 0))
  return Math.max(0, ...used) + 1
}
