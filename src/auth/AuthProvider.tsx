import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuthBackend } from './backend'
import { AuthFlow, type AuthState } from './authFlow'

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
      setState(await flow.state())
    } catch {
      setState({ status: 'signed_out' })
    }
  }, [flow])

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
