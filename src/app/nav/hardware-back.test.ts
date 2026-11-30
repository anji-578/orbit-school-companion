import { describe, expect, it, beforeEach } from 'vitest'
import {
  __dispatchHardwareBackForTests,
  __resetHardwareBackHandlersForTests,
  registerHardwareBackHandler,
} from './hardware-back'
import { handleHardwareBack, initialNavState, studentNavReducer } from './student-nav-reducer'

describe('hardware back bridge', () => {
  beforeEach(() => {
    __resetHardwareBackHandlersForTests()
  })

  it('prefers the most recently registered handler', () => {
    registerHardwareBackHandler(() => 'root')
    registerHardwareBackHandler(() => 'handled')
    expect(__dispatchHardwareBackForTests()).toBe('handled')
  })

  it('skips pass handlers until one claims the event', () => {
    registerHardwareBackHandler(() => 'root')
    registerHardwareBackHandler(() => 'pass')
    expect(__dispatchHardwareBackForTests()).toBe('root')
  })
})

describe('handleHardwareBack navigation', () => {
  it('pops nested screens before leaving the app', () => {
    let s = initialNavState('home')
    s = studentNavReducer(s, { type: 'push', dest: 'schedule', title: 'Classes' })
    expect(s.stack.length).toBeGreaterThan(1)

    const first = handleHardwareBack(s)
    expect(first.exitApp).toBe(false)
    expect(first.state.stack.length).toBe(s.stack.length - 1)

    // After popping to tab root (learn), next back goes Home — still not exit.
    const second = handleHardwareBack(first.state)
    expect(second.exitApp).toBe(false)
    expect(second.state.tab).toBe('home')

    expect(handleHardwareBack(second.state).exitApp).toBe(true)
  })
})
