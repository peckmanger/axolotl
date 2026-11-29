import type { DirHandleLike, DirectoryPicker, FileHandleLike } from './fsTypes'

// The Mac's master folder (e.g. in iCloud Drive), picked once with the File
// System Access API and remembered between launches.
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
    return this.withRoot(async (root) => {
      const file = await getFile(root, path, false)
      return file ? (await file.getFile()).text() : null
    })
  }

  async writeText(path: string, text: string): Promise<void> {
    return this.withRoot(async (root) => {
      const file = (await getFile(root, path, true))!
      // createWritable writes to a swap file and replaces the original on close.
      const w = await file.createWritable()
      await w.write(text)
      await w.close()
    })
  }

  async readJson<T>(path: string): Promise<T | null> {
    const text = await this.readText(path)
    return text === null ? null : (JSON.parse(text) as T)
  }

  async writeJson(path: string, value: unknown): Promise<void> {
    await this.writeText(path, JSON.stringify(value, null, 2) + '\n')
  }

  /**
   * Lists files in a directory. iCloud placeholders (".name.json.icloud",
   * files not downloaded to this Mac) are reported separately.
   */
  async list(dir: string): Promise<{ files: string[]; notDownloaded: string[] }> {
    return this.withRoot(async (root) => {
      const d = await getDir(root, dir, false)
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
    })
  }

  async remove(path: string): Promise<void> {
    return this.withRoot(async (root) => {
      const parts = splitPath(path)
      const d = await getDir(root, parts.slice(0, -1).join('/'), false)
      if (!d) return
      try {
        await d.removeEntry(parts[parts.length - 1])
      } catch (e) {
        if (!isNamed(e, 'NotFoundError')) throw e
      }
    })
  }
}

// ------------------------------------------------------------------ helpers

function splitPath(path: string): string[] {
  const parts = path.split('/').filter(Boolean)
  if (parts.some((p) => p === '..' || p === '.')) throw new Error(`Bad path: ${path}`)
  return parts
}

async function getDir(root: DirHandleLike, path: string, create: boolean): Promise<DirHandleLike | null> {
  let d = root
  for (const part of splitPath(path)) {
    try {
      d = await d.getDirectoryHandle(part, { create })
    } catch (e) {
      if (!create && isNamed(e, 'NotFoundError', 'TypeMismatchError')) return null
      throw e
    }
  }
  return d
}

async function getFile(root: DirHandleLike, path: string, create: boolean): Promise<FileHandleLike | null> {
  const parts = splitPath(path)
  const dir = await getDir(root, parts.slice(0, -1).join('/'), create)
  if (!dir) return null
  try {
    return await dir.getFileHandle(parts[parts.length - 1], { create })
  } catch (e) {
    if (!create && isNamed(e, 'NotFoundError', 'TypeMismatchError')) return null
    throw e
  }
}

async function readManifest(root: DirHandleLike): Promise<FolderManifest | null> {
  const f = await getFile(root, `${MANIFEST_DIR}/${MANIFEST_FILE}`, false)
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
  const f = (await getFile(root, `${MANIFEST_DIR}/${MANIFEST_FILE}`, true))!
  const w = await f.createWritable()
  await w.write(JSON.stringify(m, null, 2) + '\n')
  await w.close()
  return m
}
