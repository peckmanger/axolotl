// The pixel axolotl (V2.33.0). Every frame is a small grid of colour keys,
// built from simple shapes and then outlined, so a pose is a few numbers and
// not a picture to download.

/** Peach, with the gills in signal orange. */
const COLOURS: Record<string, string> = {
  o: '#3b1508', // outline
  i: '#c9704f', // line where one part lies over another
  b: '#ffd3bd', // body
  s: '#f3a98a', // shade
  l: '#ffeadf', // light
  g: '#ff5000', // gills
  d: '#c43a00', // the gills behind
  c: '#ff8f6b', // cheeks and gill tips
  f: '#ffb999', // fin
  e: '#160a06', // eye
  w: '#ffffff', // the light in the eye
}

export type Frame = string[][]
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

class Grid {
  px: Frame
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = Array.from({ length: h }, () => Array<string>(w).fill(''))
  }

  set(x: number, y: number, k: string) {
    x = Math.round(x)
    y = Math.round(y)
    if (y >= 0 && y < this.h && x >= 0 && x < this.w) this.px[y][x] = k
  }

  /** A filled ellipse, only over the colours named in `only` if given. */
  ell(cx: number, cy: number, rx: number, ry: number, k: string, only?: string) {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const inside = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
        if (inside && (!only || this.px[y][x] === only)) this.px[y][x] = k
      }
  }

  line(x0: number, y0: number, x1: number, y1: number, k: string, thick = 1) {
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) * 2 || 1
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n
      const y = y0 + ((y1 - y0) * i) / n
      for (let a = 0; a < thick; a++) for (let b = 0; b < thick; b++) this.set(x + a, y + b, k)
    }
  }

  /** A stalk with short fronds on both sides and a round tip. */
  gill(x0: number, y0: number, x1: number, y1: number, k: string, tip: string) {
    this.line(x0, y0, x1, y1, k, 2)
    const len = Math.hypot(x1 - x0, y1 - y0)
    const nx = -(y1 - y0) / len
    const ny = (x1 - x0) / len
    for (const f of [0.45, 0.75]) {
      const x = x0 + (x1 - x0) * f
      const y = y0 + (y1 - y0) * f
      this.line(x + nx * 2, y + ny * 2, x - nx * 1.6, y - ny * 1.6, k)
    }
    this.line(x1, y1, x1, y1, tip, 2)
  }

  /** Five tall and three wide, with one bright corner. */
  eye(x: number, y: number) {
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) this.set(x + i, y + j, 'e')
    this.set(x, y + 1, 'w')
    this.set(x + 1, y + 1, 'w')
  }

  private beside(x: number, y: number) {
    return SIDES.some(([a, b]) => this.px[y + b]?.[x + a])
  }

  /** Every empty pixel beside a filled one. */
  private edge(): [number, number][] {
    const out: [number, number][] = []
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.px[y][x] && this.beside(x, y)) out.push([x, y])
    return out
  }

  outline() {
    for (const [x, y] of this.edge()) this.px[y][x] = 'o'
  }

  /** Draws one part on its own layer and puts it down, with a line where it lies over another part. */
  lay(draw: (part: Grid) => void) {
    const part = new Grid(this.w, this.h)
    draw(part)
    for (const [x, y] of part.edge()) if (this.px[y][x]) this.px[y][x] = 'i'
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (part.px[y][x]) this.px[y][x] = part.px[y][x]
  }
}

export const WALK_WIDTH = 58
export const WALK_HEIGHT = 36

/** Walking to the right, one of eight frames. */
export function walk(t: number): Frame {
  const g = new Grid(WALK_WIDTH, WALK_HEIGHT)
  const a = (t / 8) * Math.PI * 2
  const y = 4 - Math.round(Math.abs(Math.sin(a)))
  const sway = Math.sin(a) * 1.8
  const lift = Math.round(Math.sin(a))
  const leg = (x: number, phase: number, k: string) =>
    g.lay((p) => {
      const s = Math.round(Math.sin(a + phase) * 2.4)
      const up = Math.round(Math.max(0, Math.cos(a + phase)) * 1.6)
      p.line(x, 25 + y, x + s, 32 - up, k, 3)
      p.line(x + s + 3, 34 - up, x + s + 4, 34 - up, k)
    })
  // The far side first: legs and gills.
  leg(19, Math.PI, 's')
  leg(31, 0, 's')
  g.lay((p) => p.gill(44, 10 + y, 47, 1 + y + lift, 'd', 'd'))
  // Tail: a fin with the body colour running through its middle, then the trunk.
  const spine = (i: number) => {
    const f = i / 18
    return [20 - i, 22 + y - f * 5 + sway * f * f, f]
  }
  g.lay((p) => {
    for (let i = 0; i <= 18; i++) {
      const [x, c, f] = spine(i)
      const r = 2.5 + 3.2 * Math.sin(Math.PI * Math.min(1, 0.15 + f * 0.85)) - f * 1.2
      for (let d = Math.round(c - r); d <= Math.round(c + r * 0.8); d++) p.set(x, d, 'f')
    }
    p.ell(25, 16.5 + y, 10, 2.4, 'f')
    for (let i = 0; i <= 14; i++) {
      const [x, c, f] = spine(i)
      const r = 3.4 * (1 - f * 1.2)
      for (let d = Math.round(c - r); d <= Math.round(c + r); d++) p.set(x, d, 'b')
    }
    p.ell(25, 22 + y, 11, 5.6, 'b')
    p.ell(25, 26 + y, 9, 2, 's', 'b')
  })
  leg(17, 0, 'b')
  leg(30, Math.PI, 'b')
  // Head, with the near gills on top, swept back by the pulling.
  g.lay((p) => {
    p.ell(43, 18 + y, 11.5, 9.2, 'b')
    p.ell(43.5, 25 + y, 8.5, 2.2, 's', 'b')
    p.ell(44, 12 + y, 6, 1.7, 'l', 'b')
  })
  g.lay((p) => p.gill(37, 11 + y, 33, 2 + y + lift, 'g', 'c'))
  g.lay((p) => p.gill(34, 14 + y, 26, 8 + y + lift, 'g', 'c'))
  g.lay((p) => p.gill(33, 19 + y, 23, 17 + y + lift, 'g', 'c'))
  g.outline()
  g.eye(45, 15 + y)
  for (const [x, q] of [[47, 22], [48, 23], [49, 23], [50, 23], [51, 22]]) g.set(x, q + y, 'o')
  for (const x of [41, 42, 43]) g.line(x, 21 + y, x, 22 + y, 'c')
  return g.px
}

export interface Pose {
  /** 0 to 1: how far the waving arm is raised. */
  up?: number
  /** Sideways, in pixels. */
  wave?: number
  blink?: boolean
  wink?: boolean
  /** Spreads the gills by a pixel. */
  puff?: number
}

/** Sitting and facing you. */
export function pose({ up = 1, wave = 0, blink = false, wink = false, puff = 0 }: Pose = {}): Frame {
  const g = new Grid(58, 51)
  g.lay((p) => {
    const at = (f: number) => [26 - Math.sin(f * 2.2) * 15, 43 - f * f * 11]
    const tail = (steps: number, k: string, r: (f: number) => number) => {
      for (let i = 0; i <= steps; i++) {
        const [x, y] = at(i / 30)
        p.ell(x, y, r(i / 30), r(i / 30), k)
      }
    }
    tail(30, 'f', (f) => 4.4 - f * 2.4)
    tail(24, 'b', (f) => 2.9 - f * 2.6)
  })
  g.gill(15, 13, 7 - puff, 4 - puff, 'g', 'c')
  g.gill(13, 18, 2 - puff, 16, 'g', 'c')
  g.gill(14, 23, 4 - puff, 27 + puff, 'g', 'c')
  g.gill(41, 13, 49 + puff, 4 - puff, 'g', 'c')
  g.gill(43, 18, 54 + puff, 16, 'g', 'c')
  g.gill(42, 23, 52 + puff, 27 + puff, 'g', 'c')
  g.lay((p) => {
    p.line(22, 44, 21, 46, 'b', 4)
    p.line(33, 44, 34, 46, 'b', 4)
  })
  g.lay((p) => {
    p.ell(29, 37, 8.5, 8.5, 'b')
    p.ell(29, 39.5, 5, 5.4, 'l', 'b')
  })
  g.lay((p) => p.line(20, 34, 16, 39, 'b', 3))
  g.lay((p) => {
    p.ell(29, 18.5, 16, 12, 'b')
    p.ell(29, 28, 12, 2.6, 's', 'b')
    p.ell(29, 10.5, 8, 2, 'l', 'b')
  })
  g.lay((p) => {
    const x = 45 + wave
    const y = 40 - up * 10
    p.line(35, 35, x, y, 'b', 3)
    p.line(x + 1, y - 1, x + 1 + Math.sign(wave), y - 1, 'b')
    p.set(x + 3, y, 'b')
  })
  g.outline()
  const eye = (x: number, shut: boolean) => {
    if (!shut) return g.eye(x, 15)
    g.set(x - 1, 19, 'e')
    g.line(x, 18, x + 2, 18, 'e')
    g.set(x + 3, 19, 'e')
  }
  eye(20, blink)
  eye(36, blink || wink)
  for (const [x, y] of [[25, 22], [26, 23], [27, 24], [28, 24], [29, 24], [30, 24], [31, 24], [32, 23], [33, 22]]) g.set(x, y, 'o')
  for (const x of [16, 17, 18, 40, 41, 42]) g.line(x, 22, x, 23, 'c')
  return g.px
}

/** Paints a frame, each of its pixels `scale` screen pixels wide. */
export function paint(canvas: HTMLCanvasElement, px: Frame, scale: number) {
  const w = px[0].length * scale
  const h = px.length * scale
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  px.forEach((row, y) =>
    row.forEach((k, x) => {
      if (!k) return
      ctx.fillStyle = COLOURS[k]
      ctx.fillRect(x * scale, y * scale, scale, scale)
    }),
  )
}
