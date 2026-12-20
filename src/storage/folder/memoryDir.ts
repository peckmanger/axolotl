import type { DirHandleLike, FileHandleLike, FileLike } from './fsTypes'

// A folder that lives only in memory. The demo site (V2.7.0) uses it so the
// app behaves as on a Mac with its lab book folder connected, without asking
// for a folder or keeping anything once the page closes.

type Entry = { kind: 'file'; data: string | Blob; lastModified: number } | { kind: 'directory'; dir: MemoryDir }

const notFound = (name: string) => Object.assign(new Error(`${name} not found`), { name: 'NotFoundError' })

class MemoryFile implements FileHandleLike {
  readonly kind = 'file' as const
  constructor(
    readonly name: string,
    private entry: Entry & { kind: 'file' },
  ) {}

  async getFile(): Promise<FileLike> {
    const { data, lastModified } = this.entry
    const blob = typeof data === 'string' ? new Blob([data]) : data
    return { text: () => blob.text(), arrayBuffer: () => blob.arrayBuffer(), lastModified, size: blob.size, type: blob.type }
  }

  async createWritable() {
    const parts: (string | Blob | ArrayBuffer)[] = []
    return {
      write: async (d: string | Blob | ArrayBuffer) => void parts.push(d),
      close: async () => {
        this.entry.data = parts.every((p) => typeof p === 'string') ? parts.join('') : new Blob(parts)
        this.entry.lastModified = Date.now()
      },
    }
  }
}

export class MemoryDir implements DirHandleLike {
  readonly kind = 'directory' as const
  private entries = new Map<string, Entry>()
  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandleLike> {
    const e = this.entries.get(name)
    if (e?.kind === 'directory') return e.dir
    if (e || !opts?.create) throw notFound(name)
    const dir = new MemoryDir(name)
    this.entries.set(name, { kind: 'directory', dir })
    return dir
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike> {
    let e = this.entries.get(name)
    if (e?.kind === 'directory') throw Object.assign(new Error(`${name} is a folder`), { name: 'TypeMismatchError' })
    if (!e) {
      if (!opts?.create) throw notFound(name)
      e = { kind: 'file', data: '', lastModified: Date.now() }
      this.entries.set(name, e)
    }
    return new MemoryFile(name, e)
  }

  async removeEntry(name: string) {
    if (!this.entries.delete(name)) throw notFound(name)
  }

  async *keys() {
    yield* this.entries.keys()
  }

  async *values() {
    for (const [name, e] of this.entries) yield e.kind === 'directory' ? e.dir : new MemoryFile(name, e)
  }

  async queryPermission() {
    return 'granted' as const
  }

  async requestPermission() {
    return 'granted' as const
  }
}

/**
 * Remembers the folder for as long as the tab is open. The demo's folder
 * cannot go into IndexedDB: a structured clone of it would lose its methods.
 */
export function memoryHandleStore() {
  // Starts empty: a folder nobody has adopted yet, so the first connect takes
  // it as it is instead of calling it the wrong folder.
  let saved: { handle: DirHandleLike; folderId: string } | null = null
  return {
    load: async () => saved,
    save: async (handle: DirHandleLike, id: string) => void (saved = { handle, folderId: id }),
    clear: async () => void (saved = null),
  }
}
