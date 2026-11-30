/**
 * Android hardware back — single Capacitor listener, multiple in-app handlers.
 * Nested screens must pop; only the true app root backgrounds the activity.
 */

export type HardwareBackResult = 'handled' | 'root' | 'pass'

type HardwareBackHandler = () => HardwareBackResult

const handlers = new Set<HardwareBackHandler>()
let listening = false
let listenAttempt: Promise<void> | null = null

/** Register a back handler. Last registered runs first (active screen wins). */
export function registerHardwareBackHandler(handler: HardwareBackHandler): () => void {
  handlers.add(handler)
  void ensureHardwareBackListening()
  return () => {
    handlers.delete(handler)
  }
}

/** Background the Android task instead of finishing the process. */
export async function leaveAppToBackground(): Promise<void> {
  try {
    const { App } = await import('@capacitor/app')
    await App.minimizeApp()
  } catch {
    /* web / unsupported */
  }
}

function runHardwareBackHandlers(): HardwareBackResult | 'empty' {
  const ordered = [...handlers].reverse()
  if (!ordered.length) return 'empty'
  for (const handler of ordered) {
    const result = handler()
    if (result === 'pass') continue
    return result
  }
  return 'empty'
}

export async function ensureHardwareBackListening(): Promise<void> {
  if (listening) return
  if (listenAttempt) return listenAttempt

  listenAttempt = (async () => {
    try {
      const { Capacitor } = await import('@capacitor/core')
      if (!Capacitor.isNativePlatform()) return

      const { App } = await import('@capacitor/app')
      await App.addListener('backButton', () => {
        const result = runHardwareBackHandlers()
        if (result === 'handled') return
        void leaveAppToBackground()
      })
      listening = true
    } catch {
      listening = false
    } finally {
      listenAttempt = null
    }
  })()

  return listenAttempt
}

/** Test helper — clear handler set between unit tests. */
export function __resetHardwareBackHandlersForTests(): void {
  handlers.clear()
  listening = false
  listenAttempt = null
}

/** Test helper — invoke as if the OS fired back (no Capacitor). */
export function __dispatchHardwareBackForTests(): HardwareBackResult | 'empty' {
  return runHardwareBackHandlers()
}
