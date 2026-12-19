import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AuthBackend } from './backend'
import { AuthFlow, type AuthState } from './authFlow'
import { AuthError } from './backend'
import { lastReady, noteState } from '../lib/authMemory'

interface AuthCtx {
  state: AuthState | null
  flow: AuthFlow
  backend: AuthBackend
  refresh(): Promise<void>
  /** Fresh recovery codes waiting to be shown once. Shown before anything else. */
  recoveryCodes: string[] | null
  setRecoveryCodes(codes: string[] | null): void
  /** What became of a password reset, shown once. */
  passwordNotice: { ok: boolean; text: string } | null
  clearPasswordNotice(): void
  /** Why a reset link did not work, for the sign-in screen. */
  linkProblem: string | null
  /** Runs a multi-step auth action without the screen switching halfway through. */
  hold<T>(fn: () => Promise<T>): Promise<T>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ backend, children }: { backend: AuthBackend; children: ReactNode }) {
  const flow = useMemo(() => new AuthFlow(backend), [backend])
  const [state, setState] = useState<AuthState | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)
  const [passwordNotice, setPasswordNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [linkProblem, setLinkProblem] = useState<string | null>(null)

  const held = useRef(0)

  const refresh = useCallback(async () => {
    if (held.current) return
    try {
      const next = await flow.state()
      noteState(next)
      setState(next)
      const n = flow.takePasswordNotice()
      if (n) setPasswordNotice(n)
      const p = flow.takeLinkProblem()
      if (p) setLinkProblem(p)
      if (next.status !== 'signed_out') setLinkProblem(null)
    } catch (e) {
      // No connection (e.g. the app opened at the bench, offline, with an
      // expired access token): stay signed in on this device and work from
      // the cache. The session is still stored and refreshes once online.
      const last = lastReady()
      if (e instanceof AuthError && e.code === 'network' && last) setState(last)
      else {
        const out = { status: 'signed_out' } as const
        noteState(out, e instanceof Error ? e.message : String(e))
        setState(out)
      }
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

  return <Ctx.Provider value={{ state, flow, backend, refresh, recoveryCodes, setRecoveryCodes, hold, passwordNotice, clearPasswordNotice: () => setPasswordNotice(null), linkProblem }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}

/** The signed-in account's email, or '' outside the provider (tests, previews). */
export function useAccountEmail(): string {
  const c = useContext(Ctx)
  const s = c?.state
  return s && 'session' in s ? s.session.email : ''
}

/** The auth context, or null outside the provider (tests, previews). */
export function useAuthOptional() {
  return useContext(Ctx)
}
