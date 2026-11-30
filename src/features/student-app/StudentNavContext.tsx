import { useEffect, useMemo, useReducer, useCallback, useRef, type ReactNode } from 'react'
import { createContext, useContext } from 'react'
import type { StudentDestination, StudentNavParams, StudentTab } from './studentNav'
import {
  deepFocus as computeDeepFocus,
  handleHardwareBack,
  initialNavState,
  studentNavReducer,
  type NavState,
} from '@/app/nav/student-nav-reducer'
import { registerHardwareBackHandler } from '@/app/nav/hardware-back'
import { resolveOrbitDeepLink } from '@/app/nav/deep-link'
import { logger } from '@/services/logger'

const NAV_PERSIST_KEY = 'orbit-student-nav-v1'
const NAV_TTL_MS = 1000 * 60 * 60 * 12

type StudentNavValue = {
  tab: StudentTab
  stack: NavState['stack']
  setTab: (tab: StudentTab) => void
  push: (dest: StudentDestination, params?: StudentNavParams, title?: string) => void
  pop: () => void
  resetToTab: (tab: StudentTab) => void
  current: NavState['stack'][number]
  canGoBack: boolean
  params: StudentNavParams
  deepFocus: boolean
  askOrbitOpen: boolean
  askOrbitSeed: string
  logoutConfirmOpen: boolean
  openAskOrbit: (seed?: string) => void
  closeAskOrbit: () => void
  openLogoutConfirm: () => void
  closeLogoutConfirm: () => void
}

const StudentNavContext = createContext<StudentNavValue | null>(null)

function loadPersistedNav(): NavState | null {
  try {
    const raw = localStorage.getItem(NAV_PERSIST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { savedAt: number; state: NavState }
    if (!parsed?.state || Date.now() - parsed.savedAt > NAV_TTL_MS) return null
    if (!parsed.state.stack?.length) return null
    return {
      ...parsed.state,
      logoutConfirmOpen: Boolean(parsed.state.logoutConfirmOpen),
      askOrbitOpen: Boolean(parsed.state.askOrbitOpen),
      askOrbitSeed: parsed.state.askOrbitSeed ?? '',
    }
  } catch {
    return null
  }
}

function persistNav(state: NavState) {
  try {
    localStorage.setItem(NAV_PERSIST_KEY, JSON.stringify({ savedAt: Date.now(), state }))
  } catch {
    /* quota */
  }
}

export function StudentNavProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(
    studentNavReducer,
    undefined,
    () => loadPersistedNav() ?? initialNavState('home'),
  )
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    persistNav(state)
  }, [state])

  // Keep WebView history depth aligned so OS back never finishes the activity early.
  useEffect(() => {
    const depth =
      Math.max(0, state.stack.length - 1) +
      (state.tab !== 'home' ? 1 : 0) +
      (state.askOrbitOpen ? 1 : 0) +
      (state.logoutConfirmOpen ? 1 : 0)
    try {
      const current = (window.history.state as { orbitDepth?: number } | null)?.orbitDepth ?? 0
      if (depth > current) {
        window.history.pushState({ orbitDepth: depth }, '')
      } else if (depth < current) {
        window.history.replaceState({ orbitDepth: depth }, '')
      } else if (current === 0 && depth === 0) {
        window.history.replaceState({ orbitDepth: 0 }, '')
      }
    } catch {
      /* ignore */
    }
  }, [state.stack.length, state.tab, state.askOrbitOpen, state.logoutConfirmOpen])

  useEffect(() => {
    const unregister = registerHardwareBackHandler(() => {
      const result = handleHardwareBack(stateRef.current)
      if (result.exitApp) return 'root'
      dispatch({ type: 'restore', state: result.state })
      return 'handled'
    })

    const onPopState = () => {
      const result = handleHardwareBack(stateRef.current)
      if (!result.exitApp) dispatch({ type: 'restore', state: result.state })
    }
    window.addEventListener('popstate', onPopState)

    let urlHandle: { remove: () => Promise<void> } | undefined
    let cancelled = false
    void (async () => {
      try {
        const { App } = await import('@capacitor/app')
        if (cancelled) return
        urlHandle = await App.addListener('appUrlOpen', ({ url }) => {
          const link = resolveOrbitDeepLink(url)
          if (!link.ok) {
            dispatch({ type: 'push', dest: 'alerts', title: 'Notifications' })
            return
          }
          dispatch({
            type: 'push',
            dest: link.dest,
            params: link.params,
            title: link.title,
          })
        })
      } catch {
        /* web */
      }
    })()

    return () => {
      cancelled = true
      unregister()
      window.removeEventListener('popstate', onPopState)
      void urlHandle?.remove()
    }
  }, [])

  const setTab = useCallback((tab: StudentTab) => dispatch({ type: 'setTab', tab }), [])
  const resetToTab = setTab
  const push = useCallback((dest: StudentDestination, params?: StudentNavParams, title?: string) => {
    dispatch({ type: 'push', dest, params, title })
  }, [])
  const pop = useCallback(() => dispatch({ type: 'pop' }), [])
  const openAskOrbit = useCallback((seed?: string) => {
    dispatch({ type: 'openAskOrbit', seed })
    logger.debug('ask_orbit_open')
  }, [])
  const closeAskOrbit = useCallback(() => dispatch({ type: 'closeAskOrbit' }), [])
  const openLogoutConfirm = useCallback(() => dispatch({ type: 'openLogoutConfirm' }), [])
  const closeLogoutConfirm = useCallback(() => dispatch({ type: 'closeLogoutConfirm' }), [])

  const value = useMemo(() => {
    const current = state.stack[state.stack.length - 1] ?? { dest: 'home' as const }
    const canGoBack = state.stack.length > 1
    const params = current.params ?? {}
    const deepFocus = computeDeepFocus(state.stack)
    return {
      tab: state.tab,
      stack: state.stack,
      setTab,
      push,
      pop,
      resetToTab,
      current,
      canGoBack,
      params,
      deepFocus,
      askOrbitOpen: state.askOrbitOpen,
      askOrbitSeed: state.askOrbitSeed,
      logoutConfirmOpen: state.logoutConfirmOpen,
      openAskOrbit,
      closeAskOrbit,
      openLogoutConfirm,
      closeLogoutConfirm,
    }
  }, [
    state,
    setTab,
    push,
    pop,
    resetToTab,
    openAskOrbit,
    closeAskOrbit,
    openLogoutConfirm,
    closeLogoutConfirm,
  ])

  return <StudentNavContext.Provider value={value}>{children}</StudentNavContext.Provider>
}

export function useStudentNav() {
  const ctx = useContext(StudentNavContext)
  if (!ctx) throw new Error('useStudentNav must be used inside StudentNavProvider')
  return ctx
}
