import { Suspense, lazy, useEffect, useMemo, useRef } from 'react'
import { Header } from './components/layout/Header'
import { MobileSimulator } from './components/layout/MobileSimulator'
import { Sidebar, getRoleMeta } from './components/layout/Sidebar'
import { ToastHost } from './components/layout/ToastHost'
import { translate } from './i18n'
import { useAuthStore } from './auth/authStore'
import { useOrbitStore } from './store/orbitStore'
import { childClassLabel } from './lib/linkedStudent'
import { loadDemoFixturesIfEnabled } from '@/dev/loadDemoFixtures'
import { registerHardwareBackHandler } from '@/app/nav/hardware-back'

const StudentApp = lazy(() =>
  import('./features/student-app/StudentApp').then((m) => ({ default: m.StudentApp })),
)
const MainContent = lazy(() => import('./features/MainContent').then((m) => ({ default: m.MainContent })))

function ShellFallback() {
  return (
    <div className="orbit-root grid min-h-dvh place-items-center text-sm text-slate-400" role="status">
      Loading Orbit…
    </div>
  )
}

/** Authenticated application chrome. Students get the 4-tab mobile product shell. */
export function AppShell() {
  const session = useAuthStore((s) => s.session)
  const role = useOrbitStore((s) => s.role)
  const lang = useOrbitStore((s) => s.lang)
  const tickBus = useOrbitStore((s) => s.tickBus)
  const setNotifOpen = useOrbitStore((s) => s.setNotifOpen)
  const notifOpen = useOrbitStore((s) => s.notifOpen)
  const setRole = useOrbitStore((s) => s.setRole)
  const linkedStudent = useOrbitStore((s) => s.linkedStudent)
  const hydrateFromSupabase = useOrbitStore((s) => s.hydrateFromSupabase)
  const meta = getRoleMeta(role)
  const t = (key: string) => translate(lang, key)

  const isStudent = role === 'student' || session?.role === 'student'

  useEffect(() => {
    if (session && session.role !== role) {
      setRole(session.role)
    }
  }, [session, role, setRole])

  useEffect(() => {
    if (!session || isStudent) return
    let cancelled = false
    void (async () => {
      await hydrateFromSupabase()
      if (cancelled) return
      await loadDemoFixturesIfEnabled()
    })()
    return () => {
      cancelled = true
    }
  }, [session, hydrateFromSupabase, isStudent])

  useEffect(() => {
    if (isStudent) return
    const id = window.setInterval(() => tickBus(), 900)
    return () => window.clearInterval(id)
  }, [tickBus, isStudent])

  useEffect(() => {
    if (isStudent) return
    document.documentElement.style.setProperty('--accent', meta.accent)
    document.documentElement.style.setProperty('--accent2', meta.accent2)
  }, [meta.accent, meta.accent2, isStudent])

  useEffect(() => {
    if (!notifOpen || isStudent) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [notifOpen, setNotifOpen, isStudent])

  const activeTab = useOrbitStore((s) => s.activeTab)
  const setActiveTab = useOrbitStore((s) => s.setActiveTab)
  const setMobileMenuOpen = useOrbitStore((s) => s.setMobileMenuOpen)
  const mobileMenuOpen = useOrbitStore((s) => s.mobileMenuOpen)
  const tabHistoryRef = useRef<string[]>([])
  const lastTabRef = useRef(activeTab)

  useEffect(() => {
    if (isStudent) return
    if (lastTabRef.current === activeTab) return
    const leaving = lastTabRef.current
    lastTabRef.current = activeTab
    if (activeTab === 'dashboard') {
      tabHistoryRef.current = []
      return
    }
    if (leaving) {
      tabHistoryRef.current.push(leaving)
      if (tabHistoryRef.current.length > 20) {
        tabHistoryRef.current = tabHistoryRef.current.slice(-20)
      }
    }
  }, [activeTab, isStudent])

  useEffect(() => {
    if (isStudent) return
    return registerHardwareBackHandler(() => {
      if (notifOpen) {
        setNotifOpen(false)
        return 'handled'
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false)
        return 'handled'
      }
      if (activeTab !== 'dashboard') {
        const previous = tabHistoryRef.current.pop()
        setActiveTab(previous && previous !== activeTab ? previous : 'dashboard')
        return 'handled'
      }
      return 'root'
    })
  }, [isStudent, notifOpen, mobileMenuOpen, activeTab, setNotifOpen, setMobileMenuOpen, setActiveTab])

  const displayName = session?.displayName ?? 'Orbit User'
  const linkedClassLabel =
    childClassLabel(linkedStudent) ||
    (linkedStudent?.className
      ? `${linkedStudent.className}${linkedStudent.section ? `-${linkedStudent.section}` : ''}`
      : null)
  const greetName = displayName.split(' ')[0]
  const subtitle = useMemo(() => {
    if (role === 'parent' && linkedClassLabel) return linkedClassLabel
    return session?.subtitle ?? translate(lang, meta.subKey)
  }, [role, linkedClassLabel, session?.subtitle, lang, meta.subKey])

  if (isStudent) {
    return (
      <Suspense fallback={<ShellFallback />}>
        <StudentApp />
      </Suspense>
    )
  }

  return (
    <div
      className="orbit-root h-dvh w-full flex relative antialiased selection:bg-[var(--accent)] selection:text-black"
      style={{ ['--accent' as string]: meta.accent, ['--accent2' as string]: meta.accent2 }}
    >
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 h-dvh">
        <Header />
        <main className="flex-1 p-4 sm:p-6 space-y-5 overflow-y-auto orbit-scroll">
          <div className="fade-up">
            <div className="flex items-center gap-2 uppercase tracking-widest text-slate-400 mb-1.5 text-[11px]">
              <span aria-hidden>{meta.emoji}</span>
              <span>{t(meta.labelKey)}</span>
            </div>
            <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-white">
              {t(meta.greetKey)}, {greetName}
            </h1>
            <p className="text-sm text-slate-400 mt-1">{subtitle}</p>
            {session?.provider === 'local-demo' ? (
              <p className="text-[10px] text-amber-300/90 mt-2 font-semibold">{t('authDemoHint')}</p>
            ) : null}
          </div>
          <Suspense fallback={<ShellFallback />}>
            <MainContent />
          </Suspense>
        </main>
      </div>

      <MobileSimulator />
      <ToastHost />
    </div>
  )
}
