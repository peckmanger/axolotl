import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { ChallengeScreen, SetPasswordScreen, EnrolScreen, RecoveryCodesScreen, SignInScreen } from './auth/AuthScreens'
import { knownDevice } from './lib/authMemory'
import { detectOs } from './lib/platform'
import { config } from './lib/config'
import { createServices, type Services } from './lib/services'
import { AppShell } from './shell/AppShell'
import { TabsProvider } from './shell/tabs'
import { APP_NAME } from './shell/Brand'
import { StorageProvider } from './storage/StorageProvider'
import type { Storage } from './storage/storage'
import { TodayPage } from './pages/TodayPage'
import { LabBookPage } from './book/LabBookPage'
import { CalendarPage } from './plan/CalendarPage'
import { TodosPage } from './plan/TodosPage'
import { CalcListPage, CalcPage } from './calc/CalcPage'
import { ExperimentPage, ProjectPage, ProjectsPage } from './projects/ProjectsPages'
import { ExperimentsPage } from './experiments/ExperimentsPage'
import { NewExperimentPage } from './experiments/NewExperimentPage'
import { ProtocolPage, ProtocolsPage } from './protocols/ProtocolPages'
import { WitnessPage } from './sharing/WitnessPage'
import { SharedPage } from './sharing/SharedPage'
import { NotePage, NotesPage } from './notes/NotesPages'
import { SettingsPage } from './settings/SettingsPage'
import { RunPage } from './runs/RunPage'
import { NotifyRuntime, PushProvider } from './notify/PushContext'
import { CulturePage, CulturesPage } from './cultures/CulturesPage'
import { ReagentPage, ReagentsPage } from './reagents/ReagentsPage'
import { RecipePage, RecipesPage } from './recipes/RecipesPages'
import { PlasmidPage, PlasmidsPage } from './plasmids/PlasmidsPages'
import { SamplePage, SamplesPage } from './samples/SamplesPages'
import { PrimerPage, PrimersPage } from './plasmids/PrimersPages'
import { PrimerDesignerPage } from './dna/PrimerDesigner'
import { SearchPage } from './search/SearchPage'
import { readProgress, STEP, useOwnWindow, writeProgress } from './welcome/progress'
import { LastStep, leftBehind, Registration } from './welcome/Registration'
import { isPhone } from './welcome/steps'

// Fetched when the tab is first opened, so the rest of the app stays as light as it was.
const MouseHousePage = lazy(() => import('./mice/MousePages').then((m) => ({ default: m.MouseHousePage })))
const MousePage = lazy(() => import('./mice/MousePages').then((m) => ({ default: m.MousePage })))
const PapersPage = lazy(() => import('./papers/PapersPage').then((m) => ({ default: m.PapersPage })))
const ReaderPage = lazy(() => import('./papers/Reader').then((m) => ({ default: m.ReaderPage })))
const later = (page: ReactNode) => <Suspense fallback={<div className="page muted" role="status">Opening…</div>}>{page}</Suspense>

function SignedIn({ services, userId }: { services: Services; userId: string }) {
  const [storage, setStorage] = useState<Storage | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // The last step of the guided sign-up needs the account to be open.
  const [welcoming, setWelcoming] = useState(() => (readProgress()?.step ?? 0) >= STEP.secondFactor)
  useEffect(() => {
    if (!welcoming) writeProgress(null)
  }, [welcoming])
  useEffect(() => {
    // The connection is left open on sign-out: a sync may still be finishing,
    // and each user has their own database, so nothing is shared.
    let live = true
    void services.openStorage(userId).then(
      (opened) => live && setStorage(opened),
      // Opening storage should not be able to fail now that the cache falls
      // back to memory, but if it ever does, say so: a page that stays blank
      // tells the person nothing (V2.13.1).
      (e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      live = false
    }
  }, [services, userId])
  if (problem)
    return (
      <div className="startup">
        <h1 className="h2">{APP_NAME} could not start</h1>
        <p>{problem}</p>
        <p className="hint">This browser may be blocking the app&rsquo;s storage. Private browsing, or a very full device, can do it.</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    )
  if (!storage) return <div className="startup" role="status" aria-live="polite">Starting {APP_NAME}&hellip;</div>
  if (welcoming)
    return (
      <StorageProvider storage={storage}>
        <LastStep userId={userId} onDone={() => setWelcoming(false)} />
      </StorageProvider>
    )
  return (
    <StorageProvider storage={storage}>
      <PushProvider api={services.push}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
        <NotifyRuntime />
        <TabsProvider>
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<TodayPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="projects/:id" element={<ProjectPage />} />
              <Route path="experiments" element={<ExperimentsPage />} />
              <Route path="experiments/new" element={<NewExperimentPage />} />
              <Route path="experiments/:id" element={<ExperimentPage />} />
              <Route path="protocols" element={<ProtocolsPage />} />
              <Route path="protocols/:templateId" element={<ProtocolPage />} />
              <Route path="notes" element={<NotesPage />} />
              <Route path="notes/:id" element={<NotePage />} />
              <Route path="book" element={<LabBookPage />} />
              <Route path="runs/:id" element={<RunPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="todos" element={<TodosPage />} />
              <Route path="plan" element={<Navigate to="/calendar" replace />} />
              <Route path="cultures" element={<CulturesPage />} />
              <Route path="cultures/:id" element={<CulturePage />} />
              <Route path="reagents" element={<ReagentsPage />} />
              <Route path="reagents/:id" element={<ReagentPage />} />
              <Route path="recipes" element={<RecipesPage />} />
              <Route path="recipes/:id" element={<RecipePage />} />
              <Route path="samples" element={<SamplesPage />} />
              <Route path="samples/:id" element={<SamplePage />} />
              <Route path="plasmids" element={<PlasmidsPage />} />
              <Route path="plasmids/:id" element={<PlasmidPage />} />
              <Route path="primers" element={<PrimersPage />} />
              <Route path="primers/design" element={<PrimerDesignerPage />} />
              <Route path="instruments" element={<Navigate to="/settings/instruments" replace />} />
              <Route path="primers/:id" element={<PrimerPage />} />
              <Route path="mice" element={later(<MouseHousePage />)} />
              <Route path="mice/:id" element={later(<MousePage />)} />
              <Route path="papers" element={later(<PapersPage />)} />
              <Route path="papers/:id" element={later(<ReaderPage />)} />
              <Route path="shared" element={<SharedPage />} />
              <Route path="witness/:id" element={<WitnessPage />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="calc" element={<CalcListPage />} />
              <Route path="calc/:id" element={<CalcPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="settings/:section" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </TabsProvider>
      </BrowserRouter>
      </PushProvider>
    </StorageProvider>
  )
}

export function Gate({ services }: { services: Services }) {
  const { state, backend, recoveryCodes, passwordNotice, clearPasswordNotice } = useAuth()
  const [chosen, setChosen] = useState({ hasAccount: false })
  const ownWindow = useOwnWindow()
  if (!state) return null
  // The guided sign-up is for a device nobody has signed in on, where there
  // are invitations. The app installed on a phone goes straight to signing in.
  const guided = !!backend.acceptCode && !chosen.hasAccount && (readProgress() !== null || !knownDevice()) && !(ownWindow && isPhone(detectOs()))
  const choose = (hasAccount: boolean) => {
    writeProgress(hasAccount ? null : { step: STEP.welcome })
    setChosen({ hasAccount }) // a new object, so the stored progress is read again
  }
  if (guided && (recoveryCodes || state.status === 'signed_out' || state.status === 'enrol_mfa' || leftBehind())) return <Registration onHave={() => choose(true)} />
  if (recoveryCodes) return <RecoveryCodesScreen codes={recoveryCodes} />
  switch (state.status) {
    case 'signed_out':
      return <SignInScreen allowSignUp={services.mode === 'demo' || import.meta.env.VITE_ALLOW_SIGNUP === '1'} onNew={backend.acceptCode && !isPhone(detectOs()) ? () => choose(false) : undefined} />
    case 'enrol_mfa':
      return <EnrolScreen />
    case 'challenge_mfa':
      return <ChallengeScreen factorId={state.factorId} />
    case 'set_password':
      return <SetPasswordScreen email={state.session.email} />
    case 'ready':
      return (
        <>
          {passwordNotice && (
            <div className={`password-notice${passwordNotice.ok ? '' : ' bad'}`} role="status">
              <span>{passwordNotice.text}</span>
              <button type="button" className="linkbtn" onClick={clearPasswordNotice}>
                OK
              </button>
            </div>
          )}
          <SignedIn services={services} userId={state.session.userId} />
        </>
      )
  }
}

function NotConfigured({ problems }: { problems: string[] }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">{APP_NAME}</div>
        <h1 className="h1">Connect Supabase</h1>
        <p>
          The settings in <code>.env.local</code> need fixing (SETUP.md, Part 6). After saving, stop the app with Control + C and run{' '}
          <code>npm run dev</code> again.
        </p>
        <ul className="stack" style={{ paddingLeft: 18, margin: 0 }}>
          {problems.map((p) => (
            <li key={p} className="error" style={{ listStyle: 'none', marginLeft: -18 }}>
              {p}
            </li>
          ))}
        </ul>
        <p className="hint">
          To try the app without a server, run <code>npm run dev:demo</code>.
        </p>
      </div>
    </main>
  )
}

export function App() {
  const services = useMemo(() => (config.ok ? createServices(config) : null), [])
  if (!config.ok || !services) return <NotConfigured problems={config.ok ? [] : config.problems} />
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
