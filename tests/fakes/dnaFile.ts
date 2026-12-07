// A SnapGene .dna file, built packet by packet, for tests that import one.
// The real format is exactly this: a type byte, a big-endian length, the
// payload, repeated. See src/domain/snapgene.ts.

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

function packet(type: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length)
  out[0] = type
  out[1] = (payload.length >>> 24) & 0xff
  out[2] = (payload.length >>> 16) & 0xff
  out[3] = (payload.length >>> 8) & 0xff
  out[4] = payload.length & 0xff
  out.set(payload, 5)
  return out
}

const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export interface DnaFixture {
  name?: string
  sequence: string
  circular?: boolean
  features?: { name: string; type: string; range: string; strand?: 1 | -1; colour?: string }[]
  primers?: { name: string; sequence: string; description?: string }[]
}

export function snapgeneFile(fixture: DnaFixture): Uint8Array<ArrayBuffer> {
  const features = (fixture.features ?? [])
    .map(
      (f) =>
        `<Feature recentID="0" name="${f.name}" type="${f.type}" directionality="${f.strand === -1 ? 2 : 1}"><Segment range="${f.range}" color="${f.colour ?? '#cccccc'}" type="standard"/></Feature>`,
    )
    .join('')
  const primers = (fixture.primers ?? [])
    .map((p) => `<Primer recentID="0" name="${p.name}" sequence="${p.sequence}" description="${p.description ?? ''}"/>`)
    .join('')
  return join(
    packet(0x09, join(bytes('SnapGene'), Uint8Array.from([0, 0, 0, 14, 0, 14]))),
    packet(0x00, join(Uint8Array.from([fixture.circular === false ? 0x00 : 0x01]), bytes(fixture.sequence))),
    packet(0x0a, bytes(`<Features nextValidID="1">${features}</Features>`)),
    packet(0x05, bytes(`<Primers>${primers}</Primers>`)),
    packet(0x06, bytes(`<Notes><Type>Synthetic</Type><CustomMapLabel>${fixture.name ?? 'pFixture'}</CustomMapLabel></Notes>`)),
  )
}

/** The same thing as a File, which is what a file input hands over. */
export const snapgeneUpload = (fixture: DnaFixture, fileName = 'fixture.dna'): File =>
  new File([snapgeneFile(fixture)], fileName, { type: 'application/octet-stream' })
