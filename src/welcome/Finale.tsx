import { useEffect, useRef, useState } from 'react'
import { APP_NAME, Mark } from '../shell/Brand'
import { stillPlease } from './Puller'
import { paint, pose } from './sprite'

const WAVE = [0, 2, 0, -1]

/** Black, the name, a wave and the orange button. About three seconds; a click or a key skips to the end. */
export function Finale({ onLaunch }: { onLaunch: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [all, setAll] = useState(stillPlease)

  useEffect(() => {
    const skip = () => setAll(true)
    window.addEventListener('keydown', skip)
    return () => window.removeEventListener('keydown', skip)
  }, [])

  useEffect(() => {
    if (stillPlease()) return void (canvas.current && paint(canvas.current, pose(), 5))
    let raf = 0
    let from = 0
    const draw = (now: number) => {
      from ||= now
      // It sits up once the name is there, then waves, winks and blinks in turn.
      const s = (now - from) / 1000 - 1.2
      const turn = Math.max(0, s) % 4.2
      const wink = turn > 2 && turn < 2.5
      if (canvas.current)
        paint(canvas.current, pose({ up: Math.min(1, Math.max(0, s * 2)), wave: turn < 1.8 ? WAVE[Math.floor(turn * 6) % 4] : 0, wink, puff: wink ? 1 : 0, blink: turn > 3.5 && turn < 3.65 }), 5)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <main className={`finale${all ? ' all' : ''}`} onClick={() => setAll(true)}>
      <h1 className="finale-brand">
        <Mark />
        {APP_NAME}
      </h1>
      <canvas ref={canvas} width={290} height={255} role="img" aria-label="A pixel axolotl waving" />
      <p>Welcome. Your bench is ready.</p>
      <button type="button" className="btn finale-go" onClick={onLaunch}>
        Launch {APP_NAME}
      </button>
    </main>
  )
}
