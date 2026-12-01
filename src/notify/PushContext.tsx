import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { noPush, type PushApi } from './pushApi'
import { loadPrefs, refreshDevice } from './device'

const Ctx = createContext<PushApi>(noPush)

export function PushProvider({ api, children }: { api: PushApi; children: ReactNode }) {
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export const usePush = () => useContext(Ctx)

/**
 * Runs once the app is open: tells the server this device is still here
 * (and in which time zone), clears the badge on the app icon, and follows a
 * tapped notification to its page when Axolotl was already open.
 */
export function NotifyRuntime() {
  const api = usePush()
  const navigate = useNavigate()

  useEffect(() => {
    void refreshDevice(api, loadPrefs()).catch(() => undefined)
  }, [api])

  useEffect(() => {
    const clear = () => {
      if (document.visibilityState !== 'visible') return
      const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> }
      void nav.clearAppBadge?.().catch(() => undefined)
    }
    clear()
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])

  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null
      if (d?.type === 'axolotl:navigate' && typeof d.url === 'string' && d.url.startsWith('/')) navigate(d.url)
    }
    sw.addEventListener('message', onMessage)
    return () => sw.removeEventListener('message', onMessage)
  }, [navigate])

  return null
}
