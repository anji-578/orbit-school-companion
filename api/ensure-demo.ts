import { getAdmin } from './_lib/supabaseAdmin.js'
import { demoEnsureAllowed } from './_lib/demoEnsure.js'
import { corsHeaders } from './_lib/cors.js'
import { asWebHandler } from './_lib/webHandler.js'

export const config = { runtime: 'nodejs' }

/** Hard-coded Sunrise demo personas — must stay in sync with src/auth/demoUsers.ts */
const DEMO_ACCOUNTS = [
  {
    role: 'student',
    email: 'student@orbit.app',
    password: 'student123',
    displayName: 'Ananya Rao',
    subtitle: 'Grade 8-A · Roll 14',
  },
  {
    role: 'parent',
    email: 'parent@orbit.app',
    password: 'parent123',
    displayName: 'Parent of Ananya',
    subtitle: 'Guardian · Grade 8-A',
  },
  {
    role: 'teacher',
    email: 'teacher@orbit.app',
    password: 'teacher123',
    displayName: 'Mrs. Sarah Davis',
    subtitle: 'Mathematics · Class Teacher Grade 8-A',
  },
  {
    role: 'school',
    email: 'admin@orbit.app',
    password: 'admin123',
    displayName: 'School Admin',
    subtitle: 'Sunrise Public School',
  },
] as const

function cors(req: Request, res: Response) {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(corsHeaders(req))) headers.set(k, v)
  return new Response(res.body, { status: res.status, headers })
}

function json(req: Request, data: unknown, status = 200) {
  return cors(req, new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
}

async function findUserIdByEmail(
  admin: NonNullable<ReturnType<typeof getAdmin>>,
  email: string,
): Promise<string | null> {
  const normalized = email.toLowerCase()
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const users = (data?.users ?? []) as Array<{ id: string; email?: string | null }>
    const hit = users.find((u) => (u.email || '').toLowerCase() === normalized)
    if (hit?.id) return hit.id
    if (users.length < 200) break
  }
  return null
}

/**
 * Ensures a documented demo account exists in Supabase Auth with the known password.
 * Only accepts exact DEMO_ACCOUNTS credentials — never arbitrary emails/passwords.
 */
async function handler(req: Request) {
  if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }))
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)

  if (!demoEnsureAllowed()) {
    return json(req, { error: 'Demo provisioning is disabled.' }, 403)
  }

  const admin = getAdmin()
  if (!admin) return json(req, { error: 'Demo ensure unavailable (missing service role).' }, 503)

  let body: { email?: string; password?: string; role?: string }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return json(req, { error: 'Invalid JSON' }, 400)
  }

  const email = (body.email || '').trim().toLowerCase()
  const password = body.password || ''
  const role = body.role || ''
  const demo = DEMO_ACCOUNTS.find((d) => d.email === email && d.password === password && d.role === role)
  if (!demo) {
    return json(req, { error: 'Not a documented demo account.' }, 403)
  }

  const meta = {
    role: demo.role,
    display_name: demo.displayName,
    subtitle: demo.subtitle,
  }

  try {
    const existingId = await findUserIdByEmail(admin, demo.email)
    let userId = existingId

    if (existingId) {
      const { error } = await admin.auth.admin.updateUserById(existingId, {
        password: demo.password,
        email_confirm: true,
        user_metadata: meta,
      })
      if (error) return json(req, { error: error.message }, 500)
    } else {
      const created = await admin.auth.admin.createUser({
        email: demo.email,
        password: demo.password,
        email_confirm: true,
        user_metadata: meta,
      })
      if (created.error || !created.data.user?.id) {
        return json(req, { error: created.error?.message || 'Could not create demo user.' }, 500)
      }
      userId = created.data.user.id
    }

    if (!userId) return json(req, { error: 'Demo user id missing.' }, 500)

    const stamp = new Date().toISOString()
    const { data: school } = await admin.from('schools').select('id').eq('code', 'SUNRISE').maybeSingle()
    const schoolId = (school?.id as string | undefined) ?? null

    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id, role, school_id')
      .eq('id', userId)
      .maybeSingle()
    if (existingProfile?.id) {
      await admin
        .from('profiles')
        .update({
          role: demo.role,
          display_name: demo.displayName,
          subtitle: demo.subtitle,
          email: demo.email,
          school_id: existingProfile.school_id || schoolId,
          updated_at: stamp,
        })
        .eq('id', userId)
    } else {
      await admin.from('profiles').insert({
        id: userId,
        role: demo.role,
        display_name: demo.displayName,
        subtitle: demo.subtitle,
        email: demo.email,
        school_id: schoolId,
        updated_at: stamp,
      })
    }

    if (demo.role === 'teacher' && schoolId) {
      await admin.from('teacher_classes').upsert(
        {
          school_id: schoolId,
          teacher_profile_id: userId,
          class_name: 'Grade 8',
          section: 'A',
        },
        { onConflict: 'teacher_profile_id,class_name,section' },
      )
    }

    return json(req, { ok: true, email: demo.email, role: demo.role })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Ensure demo failed'
    return json(req, { error: message }, 500)
  }
}

export default asWebHandler(handler)
