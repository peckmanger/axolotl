import { FEATURE_PALETTE } from './plasmids'

// Profile pictures (V2.6.0): one of ten unusual animals on a colour, picked
// separately. Kept on the account (Supabase user metadata), so no table.
// Anyone without one yet gets one at random, settled by their user id so it
// is the same on every device until they choose.

export interface Avatar {
  animal: string
  colour: string
}

export const ANIMALS: { id: string; label: string }[] = [
  { id: 'axolotl', label: 'Axolotl' },
  { id: 'capybara', label: 'Capybara' },
  { id: 'llama', label: 'Llama' },
  { id: 'narwhal', label: 'Narwhal' },
  { id: 'pangolin', label: 'Pangolin' },
  { id: 'platypus', label: 'Platypus' },
  { id: 'tardigrade', label: 'Tardigrade' },
  { id: 'sloth', label: 'Sloth' },
  { id: 'flamingo', label: 'Flamingo' },
  { id: 'echidna', label: 'Echidna' },
]

export const AVATAR_COLOURS = FEATURE_PALETTE

/** A small, stable hash of a string. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** The random picture someone gets before choosing one: the same everywhere for one account. */
export function defaultAvatar(userId: string): Avatar {
  const h = hash(userId)
  return { animal: ANIMALS[h % ANIMALS.length].id, colour: AVATAR_COLOURS[Math.floor(h / ANIMALS.length) % AVATAR_COLOURS.length].hex }
}

export const validAvatar = (a: Partial<Avatar> | null | undefined): a is Avatar =>
  !!a && ANIMALS.some((x) => x.id === a.animal) && typeof a.colour === 'string' && /^#[0-9a-f]{6}$/i.test(a.colour)

/** Dark ink on a light colour, white on a dark one. */
export function inkOn(colour: string): string {
  const n = parseInt(colour.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0b0b0b' : '#ffffff'
}
