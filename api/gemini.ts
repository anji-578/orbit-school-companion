import { createClient } from '@supabase/supabase-js'
import { envFirst } from './_lib/env.js'
import { corsHeaders } from './_lib/cors.js'
import { matchFaq, routeAiRequest } from './_lib/aiRoute.js'
import { getAdmin } from './_lib/supabaseAdmin.js'
import { asWebHandler } from './_lib/webHandler.js'
import {
  AI_FETCH_TIMEOUT_MS,
  AI_MAX_OUTPUT_TOKENS,
  AI_VISION_TIMEOUT_MS,
  assertImagePart,
  assertPromptSize,
  checkAiRateLimit,
  isRetryableAiStatus,
  modelsToTry,
} from './_lib/aiGuards.js'

export const config = { runtime: 'nodejs', maxDuration: 60 }

/** Server-owned tutor system — client cannot override. */
const ORBIT_TUTOR_SYSTEM = `You are Orbit AI, a careful K-12 school tutor.
Prefer uncertainty over guessing. Never invent marks, fees, attendance, or school policy.
If the question is outside school subjects, say you can only help with academics.
Keep answers concise and age-appropriate.`

/** Server-owned paper-coach system for vision+JSON — client system is ignored. */
const ORBIT_PAPER_COACH_SYSTEM = `You are Orbit AI, a patient school paper coach for Class 6–12 students in India.
You receive a photo of a student answer sheet. There is NO official answer key.
Coach mode only: judge answer quality, clarity, method, and likely misconceptions.
Never invent exact marks out of 50 unless clearly written on the paper.
If handwriting is unreadable, say so in summary and lower confidence.
Respond with ONLY strict JSON matching this schema (no markdown fences):
{
  "title": string,
  "subject": string,
  "overallQuality": "strong" | "mixed" | "needs_work",
  "confidence": number,
  "summary": string,
  "workingWell": string[],
  "needsImprovement": string[],
  "flaggedWeakness": string,
  "nextSteps": string[],
  "checkQuestion": string,
  "checkOptions": string[],
  "checkAnswerIndex": number,
  "aspects": [
    { "id": "concept"|"method"|"terminology"|"application"|"presentation"|"misconception", "score": number, "evidence": string }
  ]
}
aspects: include all 6 ids; score 0–100; evidence = short quote of what you saw on the sheet.
workingWell / needsImprovement / nextSteps: 2–4 short bullets each.
checkOptions: exactly 4 options. checkAnswerIndex is 0-based.
confidence: 0–100 integer. Prefer under-confident over overconfident.`

function getKey() {
  // Server-only. Never fall back to VITE_ (client) key material.
  return envFirst('GEMINI_API_KEY')
}

type ImagePart = { mimeType: string; data: string }

type AuthOk = { ok: true; userId: string }
type AuthFail = { ok: false; status: number; error: string }

function localDevAiOpen(): boolean {
  // Local Vite demos only — never on Vercel production or NODE_ENV=production.
  if (envFirst('VERCEL_ENV') === 'production') return false
  if (envFirst('NODE_ENV') === 'production' && envFirst('VERCEL_ENV') !== 'development') return false
  return envFirst('ORBIT_DEV_AI_OPEN') === '1' || envFirst('ORBIT_DEV_AI_OPEN') === 'true'
}

async function requireAuthedUser(req: Request): Promise<AuthOk | AuthFail> {
  const authHeader = req.headers.get('Authorization') || ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  if (!bearer) {
    // Demo walkthrough: local-demo sessions have no Supabase JWT.
    if (localDevAiOpen()) return { ok: true, userId: 'local-demo-ai' }
    return { ok: false, status: 401, error: 'Sign in required for Orbit AI' }
  }

  const url = envFirst('VITE_SUPABASE_URL', 'SUPABASE_URL')
  const anon = envFirst('VITE_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY')
  if (!url || !anon) {
    if (localDevAiOpen()) return { ok: true, userId: 'local-demo-ai' }
    return { ok: false, status: 503, error: 'Auth not configured' }
  }

  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.getUser(bearer)
  if (error || !data.user?.id) {
    if (localDevAiOpen()) return { ok: true, userId: 'local-demo-ai' }
    return { ok: false, status: 401, error: 'Unauthorized' }
  }
  return { ok: true, userId: data.user.id }
}

async function generate(
  model: string,
  key: string,
  prompt: string,
  system: string,
  jsonMode: boolean,
  image?: ImagePart,
  temperature?: number,
  timeoutMs = AI_FETCH_TIMEOUT_MS,
) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
  ]
  if (image?.data) {
    parts.unshift({
      inlineData: {
        mimeType: image.mimeType || 'image/jpeg',
        data: image.data,
      },
    })
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: typeof temperature === 'number' ? Math.min(temperature, 0.7) : jsonMode ? 0.2 : 0.45,
          maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    })

    const payload = (await response.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
      error?: { message?: string }
    } | null

    if (!response.ok) {
      return {
        ok: false as const,
        status: response.status,
        error: payload?.error?.message || `HTTP ${response.status}`,
      }
    }

    const text =
      payload?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || ''
    if (!text) return { ok: false as const, status: 502, error: 'Empty model response' }
    return { ok: true as const, text, model }
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    return {
      ok: false as const,
      status: timedOut ? 504 : 502,
      error: timedOut ? 'AI request timed out' : err instanceof Error ? err.message : 'AI request failed',
    }
  }
}

async function recordUsage(input: {
  userId: string
  requestId: string
  feature: string
  model: string | null
}): Promise<void> {
  const admin = getAdmin()
  if (!admin) return
  const profile = await admin.from('profiles').select('school_id').eq('id', input.userId).maybeSingle()
  await admin.from('ai_usage').upsert(
    {
      user_id: input.userId,
      school_id: (profile.data?.school_id as string | null) ?? null,
      feature: input.feature,
      model: input.model,
      request_id: input.requestId,
      estimated_cost: 0,
    },
    { onConflict: 'user_id,request_id' },
  )
}

async function handler(req: Request): Promise<Response> {
  try {
    const cors = corsHeaders(req)
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    if (req.method !== 'POST') {
      return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors })
    }

    const authed = await requireAuthedUser(req)
    if (authed.ok === false) {
      return Response.json({ error: authed.error }, { status: authed.status, headers: cors })
    }

    const limited = checkAiRateLimit(authed.userId)
    if (limited.ok === false) {
      return Response.json(
        { error: 'Too many AI requests. Try again shortly.' },
        { status: 429, headers: { ...cors, 'Retry-After': String(limited.retryAfterSec) } },
      )
    }

    const key = getKey()
    if (!key) {
      return Response.json({ error: 'GEMINI_API_KEY not configured on server' }, { status: 500, headers: cors })
    }

    let body: {
      prompt?: string
      jsonMode?: boolean
      imageBase64?: string
      mimeType?: string
      temperature?: number
    }
    try {
      body = (await req.json()) as typeof body
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400, headers: cors })
    }

    const prompt = (body.prompt || '').trim()
    const promptErr = assertPromptSize(prompt)
    if (promptErr) {
      const status = promptErr === 'prompt is required' ? 400 : 413
      return Response.json({ error: promptErr }, { status, headers: cors })
    }

    const jsonMode = Boolean(body.jsonMode)
    const imageBase64 = (body.imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
    const mimeType = (body.mimeType || 'image/jpeg').trim()
    const temperature = typeof body.temperature === 'number' ? body.temperature : undefined

    const imageErr = assertImagePart(imageBase64, mimeType)
    if (imageErr) {
      return Response.json({ error: imageErr }, { status: 413, headers: cors })
    }

    const image = imageBase64 ? { mimeType, data: imageBase64 } : undefined
    const requestId =
      (req.headers.get('x-orbit-request-id') || '').trim().slice(0, 80) ||
      `${authed.userId}:${prompt.slice(0, 48)}:${Math.floor(Date.now() / 60_000)}`
    const routed = routeAiRequest({ prompt, hasImage: Boolean(image), jsonMode })
    if (routed.lane === 'faq') {
      const cached = matchFaq(prompt)
      if (cached) {
        await recordUsage({ userId: authed.userId, requestId, feature: 'faq', model: 'cache' })
        return Response.json({ text: cached, model: 'cache', source: 'live' }, { headers: cors })
      }
    }

    const system = image ? ORBIT_PAPER_COACH_SYSTEM : ORBIT_TUTOR_SYSTEM
    const timeoutMs = image ? AI_VISION_TIMEOUT_MS : AI_FETCH_TIMEOUT_MS
    const errors: string[] = []
    for (const model of modelsToTry(routed.models)) {
      const result = await generate(model, key, prompt, system, jsonMode, image, temperature, timeoutMs)
      if (result.ok) {
        await recordUsage({ userId: authed.userId, requestId, feature: routed.feature, model: result.model })
        return Response.json({ text: result.text, model: result.model, source: 'live' }, { headers: cors })
      }
      errors.push(`${model}: ${result.error}`)
      if (!isRetryableAiStatus(result.status)) {
        return Response.json({ error: result.error }, { status: result.status, headers: cors })
      }
    }

    return Response.json({ error: errors[0] || 'All Gemini models failed' }, { status: 502, headers: cors })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI handler failed'
    return Response.json({ error: message }, { status: 500, headers: corsHeaders(req) })
  }
}

export default asWebHandler(handler)
