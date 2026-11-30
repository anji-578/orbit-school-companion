import type { User } from '@supabase/supabase-js'
import { getSupabase } from './supabase'

let memo: { user: User | null; at: number } | null = null
const MEMO_TTL_MS = 60_000

/**
 * Local session user — no Auth server round-trip.
 * Memoized so parallel hydrate calls don't re-hit storage on mobile.
 * Prefer this on hydrate / read paths. Use getUser() only when verifying the JWT.
 */
export async function getCachedAuthUser(): Promise<User | null> {
  if (memo && Date.now() - memo.at < MEMO_TTL_MS) return memo.user
  const supabase = getSupabase()
  if (!supabase) {
    memo = { user: null, at: Date.now() }
    return null
  }
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user ?? null
  memo = { user, at: Date.now() }
  return user
}

/** Clear after logout or auth change so the next read re-resolves. */
export function clearCachedAuthUser(): void {
  memo = null
}
