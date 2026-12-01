import type { DirHandleLike, FileHandleLike, PermissionState } from '../../src/storage/folder/fsTypes'

// An in-memory stand-in for a folder picked with the File System Access API.
// Tests can revoke permission, delete or move the folder, and add iCloud
// placeholders, which is how a real Mac folder misbehaves.

const domError = (name: string, message = name) => Object.assign(new Error(message), { name })

type Node = { kind: 'file'; text: string; bytes?: Uint8Array; lastModified: number } | { kind: 'dir'; children: Map<string, Node> }

export class FakeDisk {
  root: Node & { kind: 'dir' } = { kind: 'dir', children: new Map() }
  /** Paths whose read throws, as an "online-only" OneDrive file does offline. */
  readFailures = new Map<string, Error>()

  /** Makes reading this file fail, while it is still listed in its folder. */
  failRead(path: string, error: Error) {
    this.readFailures.set(path, error)
  }

  mkdir(path: string): Node & { kind: 'dir' } {
    let d = this.root
    for (const p of path.split('/').filter(Boolean)) {
      let next = d.children.get(p)
      if (!next) d.children.set(p, (next = { kind: 'dir', children: new Map() }))
      if (next.kind !== 'dir') throw new Error('not a dir')
      d = next
    }
    return d
  }

  lookup(path: string): Node | undefined {
    let n: Node | undefined = this.root
    for (const p of path.split('/').filter(Boolean)) {
      if (!n || n.kind !== 'dir') return undefined
      n = n.children.get(p)
    }
    return n
  }

  write(path: string, text: string, bytes?: Uint8Array) {
    const parts = path.split('/').filter(Boolean)
    const dir = this.mkdir(parts.slice(0, -1).join('/'))
    dir.children.set(parts[parts.length - 1], { kind: 'file', text, bytes, lastModified: Date.now() })
  }

  /** The bytes of a file written as a Blob (an attachment). */
  bytesOf(path: string): Uint8Array | undefined {
    const n = this.lookup(path)
    return n?.kind === 'file' ? n.bytes : undefined
  }

  read(path: string): string | undefined {
    const n = this.lookup(path)
    return n?.kind === 'file' ? n.text : undefined
  }

  remove(path: string) {
    const parts = path.split('/').filter(Boolean)
    const parent = this.lookup(parts.slice(0, -1).join('/'))
    if (parent?.kind === 'dir') parent.children.delete(parts[parts.length - 1])
  }

  /** Moves a directory, like dragging it elsewhere in Finder. */
  move(from: string, to: string) {
    const node = this.lookup(from)
    if (!node) throw new Error('nothing to move')
    this.remove(from)
    const parts = to.split('/').filter(Boolean)
    this.mkdir(parts.slice(0, -1).join('/')).children.set(parts[parts.length - 1], node)
  }

  files(prefix = ''): string[] {
    const out: string[] = []
    const walk = (n: Node, path: string) => {
      if (n.kind === 'file') out.push(path)
      else for (const [k, c] of n.children) walk(c, path ? `${path}/${k}` : k)
    }
    const start = this.lookup(prefix)
    if (start) walk(start, prefix)
    return out.sort()
  }
}

/** A handle remembers its path; if the folder is moved or deleted, operations fail with NotFoundError. */
export class FakeDirHandle implements DirHandleLike {
  kind = 'directory' as const
  name: string
  permission: PermissionState = 'granted'
  /** What requestPermission() answers (simulates the user's click). */
  grantOnRequest: PermissionState = 'granted'
  requestCount = 0

  constructor(
    public disk: FakeDisk,
    public path: string,
    private root?: FakeDirHandle,
  ) {
    this.name = path.split('/').filter(Boolean).pop() ?? ''
  }

  private top(): FakeDirHandle {
    return this.root ?? this
  }

  private node(): Node & { kind: 'dir' } {
    if (this.top().permission !== 'granted') throw domError('NotAllowedError')
    const n = this.disk.lookup(this.path)
    if (!n || n.kind !== 'dir') throw domError('NotFoundError', 'A requested file or directory could not be found')
    return n
  }

  async queryPermission() {
    return this.top().permission
  }

  async requestPermission() {
    const t = this.top()
    t.requestCount++
    t.permission = t.grantOnRequest
    return t.permission
  }

  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    const n = this.node()
    let c = n.children.get(name)
    if (!c) {
      if (!opts?.create) throw domError('NotFoundError')
      n.children.set(name, (c = { kind: 'dir', children: new Map() }))
    }
    if (c.kind !== 'dir') throw domError('TypeMismatchError')
    return new FakeDirHandle(this.disk, `${this.path}/${name}`, this.top())
  }

  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike> {
    const n = this.node()
    let c = n.children.get(name)
    if (!c) {
      if (!opts?.create) throw domError('NotFoundError')
      n.children.set(name, (c = { kind: 'file', text: '', lastModified: Date.now() }))
    }
    if (c.kind !== 'file') throw domError('TypeMismatchError')
    const path = `${this.path}/${name}`
    const disk = this.disk
    const self = this
    return {
      kind: 'file',
      name,
      async getFile() {
        self.node()
        const failure = disk.readFailures.get(path)
        if (failure) throw failure
        const f = disk.lookup(path)
        if (!f || f.kind !== 'file') throw domError('NotFoundError')
        const bytes = f.bytes
        return {
          text: async () => f.text,
          arrayBuffer: async () => (bytes ? (bytes.slice().buffer as ArrayBuffer) : (new TextEncoder().encode(f.text).slice().buffer as ArrayBuffer)),
          lastModified: f.lastModified,
          size: bytes ? bytes.length : new TextEncoder().encode(f.text).length,
        }
      },
      async createWritable() {
        let buf = ''
        let bytes: Uint8Array | undefined
        return {
          async write(data: string | Blob | ArrayBuffer) {
            if (typeof data === 'string') buf += data
            else bytes = new Uint8Array(data instanceof ArrayBuffer ? data : await data.arrayBuffer())
          },
          async close() {
            self.node()
            disk.write(path, buf, bytes)
          },
        }
      },
    }
  }

  async removeEntry(name: string) {
    const n = this.node()
    if (!n.children.has(name)) throw domError('NotFoundError')
    n.children.delete(name)
  }

  async *keys() {
    for (const k of this.node().children.keys()) yield k
  }

  async *values() {
    const n = this.node()
    for (const [k, c] of n.children) {
      if (c.kind === 'dir') yield new FakeDirHandle(this.disk, `${this.path}/${k}`, this.top())
      else yield await this.getFileHandle(k)
    }
  }
}

export function memoryHandleStore() {
  let saved: { handle: DirHandleLike; folderId: string } | null = null
  return {
    get saved() {
      return saved
    },
    async load() {
      return saved
    },
    async save(handle: DirHandleLike, folderId: string) {
      saved = { handle, folderId }
    },
    async clear() {
      saved = null
    },
  }
}
