import webpush from 'web-push'
import { env, envFirst } from './_lib/env.js'
import { corsHeaders } from './_lib/cors.js'
import { getAdmin, loadProfile, requireUser } from './_lib/supabaseAdmin.js'
import { asWebHandler } from './_lib/webHandler.js'

export const config = { runtime: 'nodejs' }

const notifyHits = new Map<string, number[]>()

function notifyRateOk(key: string, now = Date.now()): boolean {
  const windowMs = 10 * 60 * 1000
  const next = (notifyHits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (next.length >= 30) {
    notifyHits.set(key, next)
    return false
  }
  next.push(now)
  notifyHits.set(key, next)
  return true
}

type NotifyBody = {
  eventType?: string
  title?: string
  body?: string
  role?: string
  smsPhone?: string
  userId?: string
  studentId?: string
}

function cors(req: Request, res: Response) {
  const headers = new Headers(res.headers)
  const extra = corsHeaders(req)
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(res.body, { status: res.status, headers })
}

function json(req: Request, data: unknown, status = 200) {
  return cors(req, new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
}

function configureWebPush() {
  const publicKey = envFirst('VITE_VAPID_PUBLIC_KEY', 'VAPID_PUBLIC_KEY')
  const privateKey = env('VAPID_PRIVATE_KEY')
  const subject = env('VAPID_SUBJECT') || 'mailto:alerts@orbit.app'
  if (!publicKey || !privateKey) return null
  webpush.setVapidDetails(subject, publicKey, privateKey)
  return true
}

async function sendMsg91Sms(to: string, message: string) {
  const authKey = env('MSG91_AUTH_KEY')
  const sender = env('MSG91_SENDER_ID') || 'ORBITA'
  const templateId = env('MSG91_TEMPLATE_ID')
  if (!authKey) {
    return { status: 'skipped' as const, error: 'MSG91_AUTH_KEY not set' }
  }

  const params = new URLSearchParams({
    authkey: authKey,
    mobiles: to.replace(/\D/g, ''),
    message,
    sender,
    route: '4',
    country: '91',
  })
  if (templateId) params.set('DLT_TE_ID', templateId)

  const response = await fetch(`https://api.msg91.com/api/sendhttp.php?${params.toString()}`, {
    method: 'GET',
  })
  const text = await response.text()
  if (!response.ok) return { status: 'failed' as const, error: text, providerId: text }
  return { status: 'sent' as const, providerId: text }
}

async function handler(req: Request) {
  if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }))
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)

  const admin = getAdmin()
  if (!admin) return json(req, { error: 'Server misconfigured' }, 503)

  const internalSecret = env('NOTIFY_INTERNAL_SECRET')
  const providedSecret = (req.headers.get('x-orbit-notify-secret') || '').trim()
  const secretOk = Boolean(internalSecret && providedSecret && providedSecret === internalSecret)

  let callerId: string | null = null
  let schoolId: string | null = null
  let callerRole: string | null = null

  if (!secretOk) {
    const auth = await requireUser(req, admin)
    if ('error' in auth) return json(req, { error: auth.error }, auth.status)
    const profile = await loadProfile(admin, auth.user.id)
    if (!profile?.school_id) return json(req, { error: 'No school on profile' }, 400)
    if (!['teacher', 'school'].includes(profile.role)) {
      return json(req, { error: 'Only school staff can send notifications' }, 403)
    }
    callerId = auth.user.id
    schoolId = profile.school_id
    callerRole = profile.role
    if (!notifyRateOk(callerId)) {
      return json(req, { error: 'Too many notifications. Try again shortly.' }, 429)
    }
  }

  let payload: NotifyBody
  try {
    payload = (await req.json()) as NotifyBody
  } catch {
    return json(req, { error: 'Invalid JSON' }, 400)
  }

  const title = (payload.title || 'Orbit').trim().slice(0, 120)
  const body = (payload.body || '').trim().slice(0, 500)
  const eventType = (payload.eventType || 'general').trim().slice(0, 64)
  if (!body) return json(req, { error: 'body required' }, 400)

  // Internal secret path still needs an explicit school via student or fails closed for SMS fan-out
  if (secretOk && !schoolId && payload.studentId) {
    const { data: stu } = await admin
      .from('students')
      .select('school_id')
      .eq('id', payload.studentId)
      .maybeSingle()
    schoolId = (stu?.school_id as string | undefined) || null
  }

  const pushReady = configureWebPush()
  let pushSent = 0
  let pushFailed = 0
  let smsStatus: 'sent' | 'failed' | 'skipped' | 'queued' = 'skipped'
  let smsError: string | undefined

  const studentId = payload.studentId?.trim() || null
  await admin.from('app_notifications').insert({
    user_id: payload.userId || null,
    role: payload.role || null,
    event_type: eventType,
    title,
    body,
    student_id: studentId,
    data: { role: payload.role, studentId, sentBy: callerId, schoolId },
  })

  let pushQuery = admin.from('push_subscriptions').select('endpoint, p256dh, auth, user_id')
  if (studentId) {
    const recipientIds = new Set<string>()
    const { data: student } = await admin
      .from('students')
      .select('profile_id, school_id')
      .eq('id', studentId)
      .maybeSingle()
    if (schoolId && student?.school_id && student.school_id !== schoolId) {
      return json(req, { error: 'Student not in your school' }, 403)
    }
    if (!schoolId && student?.school_id) schoolId = student.school_id as string
    if (student?.profile_id) recipientIds.add(student.profile_id as string)
    const { data: parents } = await admin
      .from('parent_links')
      .select('parent_profile_id')
      .eq('student_id', studentId)
    for (const p of parents ?? []) {
      if (p.parent_profile_id) recipientIds.add(p.parent_profile_id as string)
    }
    if (recipientIds.size) pushQuery = pushQuery.in('user_id', [...recipientIds])
  } else if (schoolId) {
    const { data: members } = await admin.from('profiles').select('id').eq('school_id', schoolId).limit(500)
    const ids = (members ?? []).map((m: { id?: string }) => m.id as string).filter(Boolean)
    if (ids.length) pushQuery = pushQuery.in('user_id', ids)
  } else {
    return json(req, { error: 'school or studentId required for fan-out' }, 400)
  }

  const { data: subs } = await pushQuery
  if (pushReady && subs?.length) {
    await Promise.all(
      subs.map(async (sub: { endpoint: string; p256dh: string; auth: string; user_id: string }) => {
        try {
          const { data: pref } = await admin
            .from('alert_preferences')
            .select('push_enabled, notify_absent, notify_fees, notify_leave, notify_syllabus')
            .eq('user_id', sub.user_id)
            .maybeSingle()
          if (pref && pref.push_enabled === false) return
          if (pref) {
            if (eventType === 'absent' && pref.notify_absent === false) return
            if (eventType === 'fees' && pref.notify_fees === false) return
            if (eventType === 'leave' && pref.notify_leave === false) return
            if (eventType === 'syllabus' && pref.notify_syllabus === false) return
          }
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            JSON.stringify({ title, body, url: '/', tag: eventType }),
          )
          pushSent += 1
        } catch (err) {
          pushFailed += 1
          const message = err instanceof Error ? err.message : 'push failed'
          if (message.includes('410') || message.includes('404')) {
            await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
          }
        }
      }),
    )
  }

  const critical = eventType === 'absent' || eventType === 'fees' || eventType === 'leave'
  if (critical && schoolId) {
    const phones = new Set<string>()
    if (payload.smsPhone?.trim() && callerRole === 'school') phones.add(payload.smsPhone.trim())

    if (!phones.size && studentId) {
      const { data: student } = await admin
        .from('students')
        .select('profile_id')
        .eq('id', studentId)
        .maybeSingle()
      const prefUserIds = new Set<string>()
      if (student?.profile_id) prefUserIds.add(student.profile_id as string)
      const { data: parents } = await admin
        .from('parent_links')
        .select('parent_profile_id')
        .eq('student_id', studentId)
      for (const p of parents ?? []) {
        if (p.parent_profile_id) prefUserIds.add(p.parent_profile_id as string)
      }
      if (prefUserIds.size) {
        const { data: prefs } = await admin
          .from('alert_preferences')
          .select('user_id, phone_e164, sms_enabled, notify_absent, notify_fees, notify_leave')
          .eq('sms_enabled', true)
          .in('user_id', [...prefUserIds])
        for (const pref of prefs ?? []) {
          if (!pref.phone_e164) continue
          if (eventType === 'absent' && pref.notify_absent === false) continue
          if (eventType === 'fees' && pref.notify_fees === false) continue
          if (eventType === 'leave' && pref.notify_leave === false) continue
          phones.add(String(pref.phone_e164))
        }
      }
    } else if (!phones.size) {
      const { data: schoolMembers } = await admin.from('profiles').select('id').eq('school_id', schoolId)
      const memberIds = (schoolMembers ?? []).map((m: { id?: string }) => m.id as string)
      if (memberIds.length) {
        const { data: prefs } = await admin
          .from('alert_preferences')
          .select('user_id, phone_e164, sms_enabled, notify_absent, notify_fees, notify_leave')
          .eq('sms_enabled', true)
          .in('user_id', memberIds)
        for (const pref of prefs ?? []) {
          if (!pref.phone_e164) continue
          if (eventType === 'absent' && pref.notify_absent === false) continue
          if (eventType === 'fees' && pref.notify_fees === false) continue
          if (eventType === 'leave' && pref.notify_leave === false) continue
          phones.add(String(pref.phone_e164))
        }
      }
    }

    if (!phones.size) {
      smsStatus = 'skipped'
      smsError = 'No opted-in SMS phones in this school'
    } else {
      let anySent = false
      let anyFail = false
      for (const phone of phones) {
        const result = await sendMsg91Sms(phone, `${title}: ${body}`.slice(0, 160))
        if (result.status === 'sent') anySent = true
        if (result.status === 'failed') anyFail = true
        if (result.status === 'skipped') smsError = result.error
        await admin.from('sms_log').insert({
          to_e164: phone,
          event_type: eventType,
          body: `${title}: ${body}`.slice(0, 300),
          status: result.status,
          provider_id: result.providerId ?? null,
          error: result.error ?? null,
          cost_paise: result.status === 'sent' ? 18 : 0,
        })
      }
      smsStatus = anySent ? 'sent' : anyFail ? 'failed' : 'skipped'
    }
  }

  return json(req, {
    ok: true,
    eventType,
    pushSent,
    pushFailed,
    smsStatus,
    smsError,
    schoolId,
    configured: {
      vapid: Boolean(pushReady),
      supabaseAdmin: true,
      msg91: Boolean(env('MSG91_AUTH_KEY')),
    },
  })
}

export default asWebHandler(handler)
