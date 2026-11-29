import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuthBackend } from './backend'
import { AuthFlow, type AuthState } from './authFlow'
import { AuthError } from './backend'

const LAST_KEY = 'axolotl:last-signed-in'

/** Remembers the last fully signed-in state, or forgets it on sign-out. */
function rememberReady(s: AuthState) {
  try {
    if (s.status === 'ready') localStorage.setItem(LAST_KEY, JSON.stringify(s))
    else if (s.status === 'signed_out') localStorage.removeItem(LAST_KEY)
  } catch {
    // storage blocked: offline start just won't be available
  }
}

function lastReady(): AuthState | null {
  try {
    const s = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as AuthState | null
    return s?.status === 'ready' ? s : null
  } catch {
    return null
  }
}

interface AuthCtx {
  state: AuthState | null
  flow: AuthFlow
  backend: AuthBackend
  refresh(): Promise<void>
  /** Fresh recovery codes waiting to be shown once. Shown before anything else. */
  recoveryCodes: string[] | null
  setRecoveryCodes(codes: string[] | null): void
  /** Runs a multi-step auth action without the screen switching halfway through. */
  hold<T>(fn: () => Promise<T>): Promise<T>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ backend, children }: { backend: AuthBackend; children: ReactNode }) {
  const flow = useMemo(() => new AuthFlow(backend), [backend])
  const [state, setState] = useState<AuthState | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)

  const held = useRef(0)

  const refresh = useCallback(async () => {
    if (held.current) return
    try {
      const next = await flow.state()
      rememberReady(next)
      setState(next)
    } catch (e) {
      // No connection (e.g. the app opened at the bench, offline, with an
      // expired access token): stay signed in on this device and work from
      // the cache. The session is still stored and refreshes once online.
      const last = lastReady()
      if (e instanceof AuthError && e.code === 'network' && last) setState(last)
      else setState({ status: 'signed_out' })
    }
  }, [flow])

  // Back online: check the session properly again.
  useEffect(() => {
    const on = () => void refresh()
    window.addEventListener('online', on)
    return () => window.removeEventListener('online', on)
  }, [refresh])

  const hold = useCallback(async <T,>(fn: () => Promise<T>) => {
    held.current++
    try {
      return await fn()
    } finally {
      held.current--
    }
  }, [])

  useEffect(() => {
    void refresh()
    return backend.onChange(() => void refresh())
  }, [backend, refresh])

  return <Ctx.Provider value={{ state, flow, backend, refresh, recoveryCodes, setRecoveryCodes, hold }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}
