import { useEffect, useRef } from 'react'
import { paint, walk, WALK_HEIGHT, WALK_WIDTH } from './sprite'

// The progress bar of the sign-up, pulled along by the axolotl on a rope.

export const stillPlease = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Where it last stood, as a share of its way, so it walks on when the screen around it changes. */
let last = 0
export const backToStart = () => {
  last = 0
}

/** `at` runs from 0 to 1. With `onOut` it pulls the bar full and walks off to the right. */
export function Puller({ step, of, onOut }: { step: number; of: number; onOut?: () => void }) {
  const track = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const rope = useRef<HTMLDivElement>(null)
  const walker = useRef<HTMLCanvasElement>(null)
  const out = useRef(onOut)
  out.current = onOut
  const leaving = !!onOut

  useEffect(() => {
    let raf = 0
    let before = 0
    const draw = (now: number) => {
      const width = track.current?.clientWidth ?? 0
      const scale = width < 560 ? 2 : 3
      const ropeLength = 12 * scale
      const way = Math.max(1, width - WALK_WIDTH * scale - ropeLength)
      const goal = leaving ? width / way : step / of
      if (stillPlease()) last = goal
      // At the speed of the preview on any screen: quick over a long way, never crawling.
      const frames = before ? Math.min(6, (now - before) / 16.7) : 1
      before = now
      const left = goal - last
      const moving = Math.abs(left) * way > 1
      const pace = leaving ? 7 / way : Math.max(1.1 / way, Math.abs(left) * 0.02)
      last = moving ? last + Math.sign(left) * Math.min(Math.abs(left), pace * frames) : goal
      const x = last * way
      const beat = Math.floor(now / (leaving ? 60 : 95)) % 8
      if (walker.current) {
        paint(walker.current, walk(moving ? (left > 0 ? beat : 7 - beat) : 0), scale)
        walker.current.style.transform = `translateX(${x + ropeLength}px)`
      }
      if (fill.current) fill.current.style.width = `${x}px`
      if (rope.current) Object.assign(rope.current.style, { left: `${x}px`, width: `${ropeLength + 6 * scale}px`, bottom: `${13 * scale - 20}px`, transform: `rotate(${scale === 3 ? -9 : -7}deg)` })
      if (moving) raf = requestAnimationFrame(draw)
      else out.current?.()
    }
    const start = () => {
      cancelAnimationFrame(raf)
      before = 0
      raf = requestAnimationFrame(draw)
    }
    start()
    window.addEventListener('resize', start)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', start)
    }
  }, [step, of, leaving])

  return (
    <div className="puller" ref={track} role="progressbar" aria-label="Sign-up" aria-valuemin={0} aria-valuemax={of} aria-valuenow={leaving ? of : step}>
      <div className="puller-fill" ref={fill} />
      <div className="puller-rope" ref={rope} />
      <canvas ref={walker} width={WALK_WIDTH * 3} height={WALK_HEIGHT * 3} aria-hidden="true" />
    </div>
  )
}
