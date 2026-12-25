import type { DirHandleLike, DirectoryPicker, FileHandleLike } from './fsTypes'

// The computer's master folder (in iCloud Drive on a Mac, OneDrive or a plain
// folder on Windows), picked once with the File System Access API and
// remembered between launches.
//
// On start the remembered handle is checked without any prompt:
//   granted + folder reachable + right id  → ready
//   permission dropped by the browser       → needs_permission (one click to re-grant)
//   folder moved, deleted or unreachable    → missing (pick it again)
// When the user picks a folder whose id does not match the remembered one,
// the store stops at `mismatch` and asks before adopting it, so a wrong or
// empty folder is never silently treated as the lab book.

export const MANIFEST_DIR = '.labcompanion'
export const MANIFEST_FILE = 'folder.json'
export const FORMAT = 1

// ------------------------------------------------------------------ safety rules
//
// The browser grants the folder to the whole app, not to this file, so the
// limits on what the app may touch live here, and every read, write, list
// and delete goes through them:
//
//   * only these top-level folders, and only .json files inside them
//   * every name is plain letters, digits, dot, dash or underscore, so a
//     name can never climb out ("..") or reach a file it was not meant to
//   * no file over MAX_FILE_BYTES is read or written
//   * before a file is overwritten or deleted, its previous content is kept
//     in .labcompanion/history (the newest HISTORY_KEEP copies per file)

export const ALLOWED_ROOTS = ['projects', 'experiments', 'protocols', 'calendar', 'todos', 'notes', 'attachments', 'cultures', 'instruments', 'recipes', 'plasmids', 'papers', 'reagents', 'storage', 'mice', 'lab-book', 'settings', MANIFEST_DIR] as const

// Files that are not .json are the one exception, and they may live in
// exactly three places: an experiment's images and scans in attachments/files,
// a plasmid's map or sequence file in plasmids/files, and the PDFs of the
// paper library in papers/files. Each carries one of
// the extensions allowed for that place, is never overwritten (every name is
// unique, so there is nothing to keep in the history), and has a larger limit
// of its own, because a plate scan is not a 5 MB record.
export const BINARY_DIR = ['attachments', 'files'] as const
export const PLASMID_DIR = ['plasmids', 'files'] as const
export const PAPER_DIR = ['papers', 'files'] as const
export const BINARY_EXT = ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'gif', 'tif', 'tiff', 'pdf'] as const
/** Map images, and the sequence files a plasmid comes as: GenBank, FASTA, SnapGene. */
export const PLASMID_EXT = [...BINARY_EXT, 'gb', 'gbk', 'gbff', 'genbank', 'ape', 'dna', 'fasta', 'fa', 'fna', 'seq', 'txt'] as const
export const MAX_BINARY_BYTES = 25 * 1024 * 1024
/** A review with its supplement can be large, and PDFs never leave the computer. */
export const MAX_PAPER_BYTES = 100 * 1024 * 1024
export const isBinaryName = (name: string) => BINARY_EXT.some((e) => name.toLowerCase().endsWith(`.${e}`))
export const isPlasmidFileName = (name: string) => PLASMID_EXT.some((e) => name.toLowerCase().endsWith(`.${e}`))
/** The directories that hold files which are not records, what may go in each and how large it may be. */
const BINARY_DIRS: { dir: readonly [string, string]; allowed: (name: string) => boolean; what: string; max: number }[] = [
  { dir: BINARY_DIR, allowed: isBinaryName, what: 'a kind of file Axolotl attaches', max: MAX_BINARY_BYTES },
  { dir: PLASMID_DIR, allowed: isPlasmidFileName, what: 'a map image or sequence file', max: MAX_BINARY_BYTES },
  { dir: PAPER_DIR, allowed: (name) => name.toLowerCase().endsWith('.pdf'), what: 'a PDF', max: MAX_PAPER_BYTES },
]
/** The size limit where a file that is not a record is kept. */
const binaryLimit = (parts: string[]) => BINARY_DIRS.find((b) => parts[0] === b.dir[0] && parts[1] === b.dir[1])?.max ?? MAX_BINARY_BYTES
export const HISTORY_DIR = `${MANIFEST_DIR}/history`
export const HISTORY_KEEP = 10
export const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_DEPTH = 6
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
// Windows keeps these device names in every folder, with any extension, and
// refuses a name that ends in a dot. Refused everywhere, so a lab book
// written on a Mac always opens on a PC too.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i

/** True for a single file or folder name that Axolotl may create, on a Mac and on Windows. */
export function isSafeName(name: string): boolean {
  return SAFE_NAME.test(name) && !name.includes('..') && !name.endsWith('.') && !WINDOWS_RESERVED.test(name)
}

export class BadPathError extends Error {
  constructor(path: string, why: string) {
    super(`Bad path: ${path} (${why})`)
    this.name = 'BadPathError'
  }
}

/** Splits and checks a path the app wants to touch. Throws BadPathError for anything outside the rules. */
export function checkPath(path: string, as: 'file' | 'dir' | 'binary'): string[] {
  if (typeof path !== 'string') throw new BadPathError(String(path), 'not text')
  const parts = path.split('/')
  if (parts.some((p) => p === '')) throw new BadPathError(path, 'empty part')
  if (parts.length > MAX_DEPTH) throw new BadPathError(path, 'too deep')
  parts.forEach((p, i) => {
    if (i === 0 && p === MANIFEST_DIR) return
    if (!isSafeName(p)) throw new BadPathError(path, `"${p}" is not an allowed name`)
  })
  if (!(ALLOWED_ROOTS as readonly string[]).includes(parts[0])) throw new BadPathError(path, `"${parts[0]}" is not one of Axolotl's folders`)
  if (as === 'binary') {
    const place = BINARY_DIRS.find((b) => parts.length === 3 && parts[0] === b.dir[0] && parts[1] === b.dir[1])
    if (!place) throw new BadPathError(path, `files go in ${BINARY_DIRS.map((b) => b.dir.join('/')).join(' or ')}`)
    if (!place.allowed(parts[2])) throw new BadPathError(path, `not ${place.what}`)
    return parts
  }
  if (as === 'file' && (parts.length < 2 || !parts[parts.length - 1].endsWith('.json'))) throw new BadPathError(path, 'only .json files inside a folder')
  return parts
}

export class FileTooLargeError extends Error {
  constructor(path: string, bytes: number, limit = MAX_FILE_BYTES) {
    super(`${path} is ${Math.round(bytes / 1024)} KB, over the ${limit / 1024 / 1024} MB limit`)
    this.name = 'FileTooLargeError'
  }
}

export interface FolderManifest {
  id: string
  format: number
  createdAt: string
  app: 'lab-companion'
}

export type FolderStatus =
  | { state: 'unsupported' }
  | { state: 'not_connected' }
  | { state: 'needs_permission'; name: string }
  | { state: 'missing'; name: string }
  | { state: 'mismatch'; name: string; expectedId: string | null; foundId: string | null }
  | { state: 'ready'; name: string; folderId: string }

/** Where the folder handle is remembered. IndexedDB in the app. */
export interface HandleStore {
  load(): Promise<{ handle: DirHandleLike; folderId: string } | null>
  save(handle: DirHandleLike, folderId: string): Promise<void>
  clear(): Promise<void>
}

export class FolderUnavailableError extends Error {
  constructor(public status: FolderStatus) {
    super(`Folder not available: ${status.state}`)
    this.name = 'FolderUnavailableError'
  }
}

const RW = { mode: 'readwrite' } as const

function isNamed(e: unknown, ...names: string[]) {
  return typeof e === 'object' && e !== null && names.includes((e as { name?: string }).name ?? '')
}

export class FolderStore {
  status: FolderStatus = { state: 'not_connected' }
  private handle: DirHandleLike | null = null
  private picked: { handle: DirHandleLike; manifest: FolderManifest | null } | null = null
  private listeners = new Set<(s: FolderStatus) => void>()

  constructor(
    private handles: HandleStore,
    private opts: { supported: boolean; picker: DirectoryPicker; newId?: () => string; now?: () => Date },
  ) {
    if (!opts.supported) this.status = { state: 'unsupported' }
  }

  subscribe(l: (s: FolderStatus) => void) {
    this.listeners.add(l)
    l(this.status)
    return () => {
      this.listeners.delete(l)
    }
  }

  private setStatus(s: FolderStatus): FolderStatus {
    this.status = s
    this.listeners.forEach((l) => l(s))
    return s
  }

  get ready() {
    return this.status.state === 'ready'
  }

  // ---------------------------------------------------------------- lifecycle

  /** Startup check. Never prompts, so it is safe to call without a click. */
  async restore(): Promise<FolderStatus> {
    if (!this.opts.supported) return this.setStatus({ state: 'unsupported' })
    const saved = await this.handles.load()
    if (!saved) return this.setStatus({ state: 'not_connected' })
    this.handle = saved.handle
    return this.verify(saved.handle, saved.folderId, await saved.handle.queryPermission(RW))
  }

  /** Re-grants permission to the remembered folder. Must run from a click. */
  async regrant(): Promise<FolderStatus> {
    const saved = await this.handles.load()
    if (!saved) return this.setStatus({ state: 'not_connected' })
    this.handle = saved.handle
    return this.verify(saved.handle, saved.folderId, await saved.handle.requestPermission(RW))
  }

  /**
   * Opens the folder picker (first connect or reconnect). Must run from a
   * click. Returns `mismatch` if the folder is not the remembered one.
   */
  async connect(): Promise<FolderStatus> {
    let handle: DirHandleLike
    try {
      handle = await this.opts.picker()
    } catch (e) {
      if (isNamed(e, 'AbortError')) return this.status // user cancelled
      throw e
    }
    if ((await handle.queryPermission(RW)) !== 'granted' && (await handle.requestPermission(RW)) !== 'granted') {
      return this.status
    }
    const manifest = await readManifest(handle)
    const saved = await this.handles.load()
    const expectedId = saved?.folderId ?? null

    if (expectedId === null || manifest?.id === expectedId) {
      return this.adopt(handle, manifest)
    }
    this.picked = { handle, manifest }
    return this.setStatus({ state: 'mismatch', name: handle.name, expectedId, foundId: manifest?.id ?? null })
  }

  /** After a mismatch: use the picked folder anyway. */
  async confirmPicked(): Promise<FolderStatus> {
    if (!this.picked) return this.status
    const { handle, manifest } = this.picked
    this.picked = null
    return this.adopt(handle, manifest)
  }

  /** After a mismatch: forget the picked folder. */
  async cancelPicked(): Promise<FolderStatus> {
    this.picked = null
    return this.restore()
  }

  async disconnect(): Promise<FolderStatus> {
    await this.handles.clear()
    this.handle = null
    return this.setStatus({ state: 'not_connected' })
  }

  private async adopt(handle: DirHandleLike, manifest: FolderManifest | null): Promise<FolderStatus> {
    const m = manifest ?? (await writeManifest(handle, this.opts.newId?.() ?? crypto.randomUUID(), this.opts.now?.() ?? new Date()))
    await this.handles.save(handle, m.id)
    this.handle = handle
    return this.setStatus({ state: 'ready', name: handle.name, folderId: m.id })
  }

  private async verify(handle: DirHandleLike, folderId: string, permission: string): Promise<FolderStatus> {
    if (permission !== 'granted') return this.setStatus({ state: 'needs_permission', name: handle.name })
    try {
      // Listing fails with NotFoundError if the folder was moved or deleted.
      for await (const _ of handle.keys()) break
      const manifest = await readManifest(handle)
      if (manifest?.id !== folderId) {
        return this.setStatus({ state: 'missing', name: handle.name })
      }
      return this.setStatus({ state: 'ready', name: handle.name, folderId })
    } catch (e) {
      if (isNamed(e, 'NotAllowedError', 'SecurityError')) return this.setStatus({ state: 'needs_permission', name: handle.name })
      return this.setStatus({ state: 'missing', name: handle.name })
    }
  }

  // ---------------------------------------------------------------- file access

  /** Runs an operation on the folder; if it fails because the folder went away, updates the status. */
  private async withRoot<T>(fn: (root: DirHandleLike) => Promise<T>): Promise<T> {
    if (!this.handle || this.status.state !== 'ready') throw new FolderUnavailableError(this.status)
    const root = this.handle
    const folderId = this.status.folderId
    try {
      return await fn(root)
    } catch (e) {
      if (isNamed(e, 'NotFoundError', 'NotAllowedError', 'SecurityError', 'InvalidStateError')) {
        const s = await this.verify(root, folderId, await root.queryPermission(RW).catch(() => 'denied'))
        if (s.state !== 'ready') throw new FolderUnavailableError(s)
      }
      throw e
    }
  }

  async readText(path: string): Promise<string | null> {
    return this.withRoot(async (root) => readFileText(root, checkPath(path, 'file')))
  }

  /**
   * Writes a file. createWritable writes to a swap file and replaces the
   * original only on close, so a failed write never leaves half a file. If
   * the file already held something different, that is kept in the history
   * first.
   */
  async writeText(path: string, text: string): Promise<void> {
    return this.withRoot(async (root) => {
      const parts = checkPath(path, 'file')
      const bytes = new TextEncoder().encode(text).length
      if (bytes > MAX_FILE_BYTES) throw new FileTooLargeError(path, bytes)
      const before = await readFileText(root, parts)
      if (before === text) return
      if (before !== null) await this.keepHistory(root, parts, before)
      await writeFileText(root, parts, text)
    })
  }

  async readJson<T>(path: string): Promise<T | null> {
    const text = await this.readText(path)
    return text === null ? null : (JSON.parse(text) as T)
  }

  async writeJson(path: string, value: unknown): Promise<void> {
    await this.writeText(path, JSON.stringify(value, null, 2) + '\n')
  }

  // -------------------------------------------------------------- attachments

  /**
   * Writes an attachment. It is never an overwrite: if something is already
   * there the write is refused, because each attachment's name is unique and
   * a clash means a mistake, not a new version.
   */
  async writeBinary(path: string, data: Blob): Promise<void> {
    return this.withRoot(async (root) => {
      const parts = checkPath(path, 'binary')
      const limit = binaryLimit(parts)
      if (data.size > limit) throw new FileTooLargeError(path, data.size, limit)
      if (await getFile(root, parts, false)) throw new BadPathError(path, 'a file of that name is already there')
      await withLockRetry(async () => {
        const file = (await getFile(root, parts, true))!
        const w = await file.createWritable()
        await w.write(data)
        await w.close()
      })
    })
  }

  /** An attachment's bytes, for showing it. Null if the file is not in the folder. */
  async readBinary(path: string): Promise<Blob | null> {
    return this.withRoot(async (root) => {
      const parts = checkPath(path, 'binary')
      const handle = await getFile(root, parts, false)
      if (!handle) return null
      const file = await handle.getFile()
      const limit = binaryLimit(parts)
      if (typeof file.size === 'number' && file.size > limit) throw new FileTooLargeError(path, file.size, limit)
      if (file.arrayBuffer) return new Blob([await file.arrayBuffer()], { type: file.type ?? '' })
      return new Blob([await file.text()], { type: file.type ?? '' })
    })
  }

  /**
   * Deletes a paper's PDF, when its entry is deleted for good or its PDF is
   * swapped for another. Papers only: an experiment's images and a plasmid's
   * files are part of the record, and nothing in the app removes those.
   */
  async removePaperFile(path: string): Promise<void> {
    return this.withRoot(async (root) => {
      const parts = checkPath(path, 'binary')
      if (parts[0] !== PAPER_DIR[0]) throw new BadPathError(path, 'only a paper’s PDF can be removed')
      const d = await getDir(root, parts.slice(0, -1), false)
      try {
        await d?.removeEntry(parts[parts.length - 1])
      } catch (e) {
        if (!isNamed(e, 'NotFoundError')) throw e
      }
    })
  }

  /**
   * Lists files in a directory. iCloud placeholders (".name.json.icloud",
   * files not downloaded to this Mac) are reported separately.
   */
  async list(dir: string): Promise<{ files: string[]; notDownloaded: string[] }> {
    return this.withRoot(async (root) => listDir(root, checkPath(dir, 'dir')))
  }

  /** Deletes one file (never a folder). Its last content is kept in the history first. */
  async remove(path: string): Promise<void> {
    return this.withRoot(async (root) => {
      const parts = checkPath(path, 'file')
      const d = await getDir(root, parts.slice(0, -1), false)
      if (!d) return
      const before = await readFileText(root, parts)
      if (before !== null) await this.keepHistory(root, parts, before)
      try {
        await d.removeEntry(parts[parts.length - 1])
      } catch (e) {
        if (!isNamed(e, 'NotFoundError')) throw e
      }
    })
  }

  /** Earlier versions of a file, newest first, as paths you can read with readText. */
  async history(path: string): Promise<string[]> {
    const dir = historyDirFor(checkPath(path, 'file'))
    if (!dir) return []
    const { files } = await this.list(dir.join('/'))
    return files.reverse().map((f) => `${dir.join('/')}/${f}`)
  }

  /** Copies a file's old content into .labcompanion/history/<path>/<time>.json and trims old copies. */
  private async keepHistory(root: DirHandleLike, parts: string[], text: string) {
    const dir = historyDirFor(parts)
    if (!dir) return
    const stamp = (this.opts.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-')
    await writeFileText(root, [...dir, `${stamp}.json`], text)
    const { files } = await listDir(root, dir)
    const d = await getDir(root, dir, false)
    for (const old of files.slice(0, Math.max(0, files.length - HISTORY_KEEP))) await d?.removeEntry(old).catch(() => undefined)
  }
}

// ------------------------------------------------------------------ helpers

/** Where earlier versions of a file go. Files inside .labcompanion itself have no history. */
function historyDirFor(parts: string[]): string[] | null {
  if (parts[0] === MANIFEST_DIR) return null
  const name = parts[parts.length - 1].replace(/\.json$/, '')
  const dir = [...HISTORY_DIR.split('/'), ...parts.slice(0, -1), name]
  return dir.length < MAX_DEPTH ? dir : null
}

async function readFileText(root: DirHandleLike, parts: string[]): Promise<string | null> {
  const handle = await getFile(root, parts, false)
  if (!handle) return null
  const file = await handle.getFile()
  if (typeof file.size === 'number' && file.size > MAX_FILE_BYTES) throw new FileTooLargeError(parts.join('/'), file.size)
  return file.text()
}

async function writeFileText(root: DirHandleLike, parts: string[], text: string) {
  await withLockRetry(async () => {
    const file = (await getFile(root, parts, true))!
    const w = await file.createWritable()
    await w.write(text)
    await w.close()
  })
}

/**
 * Windows lets one program hold a file so nobody else can replace it, and
 * OneDrive (or an antivirus scan) does exactly that for a moment after a
 * file changes. The browser then refuses the write. Waiting briefly and
 * trying again is all it takes; anything else is a real error and is thrown
 * at once.
 */
export async function withLockRetry<T>(fn: () => Promise<T>, delays: number[] = LOCK_RETRY_DELAYS, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (e) {
      if (attempt >= delays.length || !isNamed(e, 'NoModificationAllowedError', 'InvalidModificationError')) throw e
      await wait(delays[attempt])
    }
  }
}
export const LOCK_RETRY_DELAYS = [150, 500, 1500]

async function listDir(root: DirHandleLike, parts: string[]) {
  const d = await getDir(root, parts, false)
  const files: string[] = []
  const notDownloaded: string[] = []
  if (!d) return { files, notDownloaded }
  for await (const entry of d.values()) {
    if (entry.kind !== 'file') continue
    const m = /^\.(.+)\.icloud$/.exec(entry.name)
    if (m) notDownloaded.push(m[1])
    else if (!entry.name.startsWith('.')) files.push(entry.name)
  }
  return { files: files.sort(), notDownloaded: notDownloaded.sort() }
}

async function getDir(root: DirHandleLike, parts: string[], create: boolean): Promise<DirHandleLike | null> {
  let d = root
  for (const part of parts) {
    try {
      d = await d.getDirectoryHandle(part, { create })
    } catch (e) {
      if (!create && isNamed(e, 'NotFoundError', 'TypeMismatchError')) return null
      throw e
    }
  }
  return d
}

async function getFile(root: DirHandleLike, parts: string[], create: boolean): Promise<FileHandleLike | null> {
  const dir = await getDir(root, parts.slice(0, -1), create)
  if (!dir) return null
  try {
    return await dir.getFileHandle(parts[parts.length - 1], { create })
  } catch (e) {
    if (!create && isNamed(e, 'NotFoundError', 'TypeMismatchError')) return null
    throw e
  }
}

async function readManifest(root: DirHandleLike): Promise<FolderManifest | null> {
  const f = await getFile(root, [MANIFEST_DIR, MANIFEST_FILE], false)
  if (!f) return null
  try {
    const m = JSON.parse(await (await f.getFile()).text()) as FolderManifest
    return m && m.app === 'lab-companion' && typeof m.id === 'string' ? m : null
  } catch {
    return null
  }
}

async function writeManifest(root: DirHandleLike, id: string, now: Date): Promise<FolderManifest> {
  const m: FolderManifest = { id, format: FORMAT, createdAt: now.toISOString(), app: 'lab-companion' }
  const f = (await getFile(root, [MANIFEST_DIR, MANIFEST_FILE], true))!
  const w = await f.createWritable()
  await w.write(JSON.stringify(m, null, 2) + '\n')
  await w.close()
  return m
}
