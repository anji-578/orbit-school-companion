import { useEffect } from 'react'
import { useAuthStore } from './authStore'
import { LandingPage } from '../features/auth/LandingPage'
import { LoginPage } from '../features/auth/LoginPage'
import { AppShell } from '../AppShell'
import { isSupabaseConfigured } from '../lib/supabaseConfig'
import { OrbitLogo } from '../components/brand/OrbitLogo'
import { ensureHardwareBackListening, registerHardwareBackHandler } from '@/app/nav/hardware-back'

/** Routes: Landing (4 profiles) → Login → Authenticated shell */
export function AuthGate() {
  const session = useAuthStore((s) => s.session)
  const pendingRole = useAuthStore((s) => s.pendingRole)
  const passwordRecovery = useAuthStore((s) => s.passwordRecovery)
  const bootstrapped = useAuthStore((s) => s.bootstrapped)
  const bootstrap = useAuthStore((s) => s.bootstrap)
  const setPendingRole = useAuthStore((s) => s.setPendingRole)
  const clearPasswordRecovery = useAuthStore((s) => s.clearPasswordRecovery)

  useEffect(() => {
    const run = () => {
      void bootstrap()
    }
    // Wait for persisted session to rehydrate so bootstrap can unlock the shell immediately.
    const persistApi = useAuthStore.persist
    if (persistApi.hasHydrated()) {
      run()
      return
    }
    return persistApi.onFinishHydration(run)
  }, [bootstrap])

  // Register early so Android back is owned by JS before the student shell lazy-loads.
  useEffect(() => {
    void ensureHardwareBackListening()
    return registerHardwareBackHandler(() => {
      if (session && !passwordRecovery) return 'pass'
      if (passwordRecovery) {
        clearPasswordRecovery()
        return 'handled'
      }
      if (pendingRole) {
        setPendingRole(null)
        return 'handled'
      }
      return 'root'
    })
  }, [session, pendingRole, passwordRecovery, setPendingRole, clearPasswordRecovery])

  if (!bootstrapped) {
    return (
      <div className="orbit-root min-h-dvh w-full flex flex-col items-center justify-center gap-4 px-6">
        <OrbitLogo variant="hero" />
        <p className="text-sm text-slate-400 font-medium tracking-wide">
          {isSupabaseConfigured() ? 'Connecting…' : 'Loading…'}
        </p>
      </div>
    )
  }

  if (session && !passwordRecovery) return <AppShell />
  if (pendingRole || passwordRecovery) return <LoginPage role={pendingRole ?? 'student'} />
  return <LandingPage />
}
