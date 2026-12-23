import { useEffect, useRef } from 'react'

/**
 * True while the component is on screen. A page that saves what is waiting as
 * you leave it finishes that save after it has gone, and must not touch its
 * own state by then.
 */
export function useShown() {
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  return shown
}
