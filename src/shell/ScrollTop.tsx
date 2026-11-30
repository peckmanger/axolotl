import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Every page starts at its top. Without this a long page followed by a short
 * one keeps the old scroll position, which on the phone looks like the app
 * opened a calculator half way down.
 */
export function ScrollTop() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
  }, [pathname, search])
  return null
}
