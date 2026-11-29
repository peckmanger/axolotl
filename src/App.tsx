import { useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { ChallengeScreen, EnrolScreen, RecoveryCodesScreen, SignInScreen } from './auth/AuthScreens'
import { isConfigured } from './lib/config'
import { createServices, type Services } from './lib/services'
import { AppShell } from './shell/AppShell'
import { APP_NAME } from './shell/Brand'
import { StorageProvider } from './storage/StorageProvider'
import type { Storage } from './storage/storage'
import { TodayPage } from './pages/TodayPage'
import { CalcPage, LabBookPage, PlanPage, ProtocolsPage } from './pages/Placeholders'
import { SettingsPage } from './pages/SettingsPage'

function SignedIn({ services, userId }: { services: Services; userId: string }) {
  const [storage, setStorage] = useState<Storage | null>(null)
  useEffect(() => {
    // The connection is left open on sign-out: a sync may still be finishing,
    // and each user has their own database, so nothing is shared.
    let live = true
    void services.openStorage(userId).then((opened) => live && setStorage(opened))
    return () => {
      live = false
    }
  }, [services, userId])
  if (!storage) return null
  return (
    <StorageProvider storage={storage}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<TodayPage />} />
            <Route path="protocols" element={<ProtocolsPage />} />
            <Route path="book" element={<LabBookPage />} />
            <Route path="plan" element={<PlanPage />} />
            <Route path="calc" element={<CalcPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </StorageProvider>
  )
}

export function Gate({ services }: { services: Services }) {
  const { state, recoveryCodes } = useAuth()
  if (!state) return null
  if (recoveryCodes) return <RecoveryCodesScreen codes={recoveryCodes} />
  switch (state.status) {
    case 'signed_out':
      return <SignInScreen />
    case 'enrol_mfa':
      return <EnrolScreen />
    case 'challenge_mfa':
      return <ChallengeScreen factorId={state.factorId} />
    case 'ready':
      return <SignedIn services={services} userId={state.session.userId} />
  }
}

function NotConfigured() {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">{APP_NAME}</div>
        <h1 className="h1">Connect Supabase</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env.local</code> and fill in your project URL and anon key, or run <code>npm run dev:demo</code> to try the
          app without a server.
        </p>
      </div>
    </main>
  )
}

export function App() {
  const services = useMemo(() => (isConfigured() ? createServices() : null), [])
  if (!services) return <NotConfigured />
  return (
    <AuthProvider backend={services.auth}>
      {services.mode === 'demo' && (
        <div className="banner signal" style={{ justifyContent: 'center' }}>
          Demo mode · nothing leaves this browser
        </div>
      )}
      <Gate services={services} />
    </AuthProvider>
  )
}
