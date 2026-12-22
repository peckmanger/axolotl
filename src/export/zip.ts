// A zip file, written and read in the browser with no library (V2.30.0).
//
// The backup is a zip because that is what every operating system opens, and
// because a restore has to work on a machine that has never heard of Axolotl.
// Files are stored, not compressed: JSON compresses well, but a stored zip is
// a handful of lines of code that cannot go wrong, and the whole lab book is
// a few megabytes. A zip made elsewhere may well be compressed, so reading
// understands deflate too, through the browser's own DecompressionStream.

export interface ZipFile {
  /** The path inside the zip, e.g. "protocols/abc.json". */
  name: string
  bytes: Uint8Array
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const textFile = (name: string, text: string): ZipFile => ({ name, bytes: encoder.encode(text) })
export const fileText = (f: ZipFile): string => decoder.decode(f.bytes)

// ------------------------------------------------------------------ crc32

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// ------------------------------------------------------------------ writing

/** MS-DOS date and time, which is what a zip entry carries. */
function dosTime(d: Date): { date: number; time: number } {
  return {
    date: (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  }
}

/** Builds the zip. The files are stored in the order given. */
export function makeZip(files: ZipFile[], now = new Date()): Blob {
  const { date, time } = dosTime(now)
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const name = encoder.encode(file.name)
    const crc = crc32(file.bytes)
    const size = file.bytes.length

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true) // version needed
    local.setUint16(6, 0x800, true) // UTF-8 names
    local.setUint16(8, 0, true) // stored
    local.setUint16(10, time, true)
    local.setUint16(12, date, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, size, true)
    local.setUint32(22, size, true)
    local.setUint16(26, name.length, true)
    local.setUint16(28, 0, true)
    parts.push(local.buffer as ArrayBuffer, name, file.bytes as unknown as BlobPart)

    const dir = new Uint8Array(46 + name.length)
    const dv = new DataView(dir.buffer)
    dv.setUint32(0, 0x02014b50, true)
    dv.setUint16(4, 20, true) // made by
    dv.setUint16(6, 20, true) // needed
    dv.setUint16(8, 0x800, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, time, true)
    dv.setUint16(14, date, true)
    dv.setUint32(16, crc, true)
    dv.setUint32(20, size, true)
    dv.setUint32(24, size, true)
    dv.setUint16(28, name.length, true)
    dv.setUint32(42, offset, true)
    dir.set(name, 46)
    central.push(dir)

    offset += 30 + name.length + size
  }

  const centralSize = central.reduce((n, c) => n + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)

  return new Blob([...parts, ...central.map((c) => c as unknown as BlobPart), end.buffer as ArrayBuffer], { type: 'application/zip' })
}

// ------------------------------------------------------------------ reading

export class NotAZipError extends Error {
  constructor(why = 'this file is not a zip') {
    super(`Axolotl could not read the backup: ${why}.`)
    this.name = 'NotAZipError'
  }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const Stream = (globalThis as { DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream
  if (!Stream) throw new NotAZipError('this browser cannot read a compressed zip')
  const stream = new Response(new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new Stream('deflate-raw')))
  return new Uint8Array(await stream.arrayBuffer())
}

/**
 * The files in a zip, read through its central directory (the only place a
 * zip is authoritative about what it holds). Directory entries are skipped.
 */
export async function readZip(data: ArrayBuffer): Promise<ZipFile[]> {
  const bytes = new Uint8Array(data)
  const dv = new DataView(data)
  // The end-of-directory record is at the end, after a comment of unknown length.
  let end = -1
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 22 - 65536; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new NotAZipError()
  const count = dv.getUint16(end + 10, true)
  let at = dv.getUint32(end + 16, true)
  const out: ZipFile[] = []
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || dv.getUint32(at, true) !== 0x02014b50) throw new NotAZipError('its index is damaged')
    const method = dv.getUint16(at + 10, true)
    const compressed = dv.getUint32(at + 20, true)
    const nameLen = dv.getUint16(at + 28, true)
    const extraLen = dv.getUint16(at + 30, true)
    const commentLen = dv.getUint16(at + 32, true)
    const localAt = dv.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen))
    at += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    if (dv.getUint32(localAt, true) !== 0x04034b50) throw new NotAZipError('one of its entries is damaged')
    const localName = dv.getUint16(localAt + 26, true)
    const localExtra = dv.getUint16(localAt + 28, true)
    const from = localAt + 30 + localName + localExtra
    const raw = bytes.subarray(from, from + compressed)
    if (method === 0) out.push({ name, bytes: raw.slice() })
    else if (method === 8) out.push({ name, bytes: await inflateRaw(raw) })
    else throw new NotAZipError(`"${name}" uses a compression Axolotl does not know`)
  }
  return out
}
