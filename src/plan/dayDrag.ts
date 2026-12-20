import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Task } from '../domain/tasks'

// V2.10.0: dragging a to-do from one day to the next.
//
// Pointer events rather than HTML5 drag-and-drop, because that does not
// happen on a touch screen at all, and the phone is half of why this exists.
// The day under the finger is found with elementFromPoint, so the drop
// targets are plain elements with a data-day.

export interface DayDrag {
  /** The to-do being dragged, if any. */
  id: string | null
  /** The day under the pointer. */
  over: string | null
  start(e: ReactPointerEvent, task: Task): void
}

export function useDayDrag(enabled: boolean, onDrop: (taskId: string, due: string) => void): DayDrag {
  const [state, setState] = useState<{ id: string; over: string | null } | null>(null)
  const live = useRef<{ id: string; over: string | null } | null>(null)
  const dropped = useRef(onDrop)
  dropped.current = onDrop

  useEffect(() => {
    if (!state) return
    const dayUnder = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-day]')?.getAttribute('data-day') ?? null
    const move = (e: PointerEvent) => {
      e.preventDefault()
      const over = dayUnder(e.clientX, e.clientY)
      if (over !== live.current?.over) {
        live.current = { id: live.current!.id, over }
        setState(live.current)
      }
    }
    const up = (e: PointerEvent) => {
      const d = live.current
      live.current = null
      setState(null)
      const over = dayUnder(e.clientX, e.clientY)
      if (d && over) dropped.current(d.id, over)
    }
    const off = () => {
      live.current = null
      setState(null)
    }
    document.addEventListener('pointermove', move, { passive: false })
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', off)
    window.addEventListener('blur', off)
    return () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', off)
      window.removeEventListener('blur', off)
    }
  }, [state])

  return {
    id: state?.id ?? null,
    over: state?.over ?? null,
    start(e, task) {
      if (!enabled || e.button !== 0) return
      e.preventDefault()
      // The grip keeps the pointer, or the page scrolls under the finger instead.
      ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
      live.current = { id: task.id, over: task.due }
      setState(live.current)
    },
  }
}
