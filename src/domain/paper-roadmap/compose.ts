import { ASPECT_LABELS, ASPECT_TO_SKILL, ROADMAP_BANK, SKILL_TITLES } from './catalog'
import type { LearningRoadmap, PaperAspectId, PaperAspectScore, RoadmapItem, SkillSignal } from './types'

const ASPECT_IDS: PaperAspectId[] = [
  'concept',
  'method',
  'terminology',
  'application',
  'presentation',
  'misconception',
]

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 50
  return Math.max(0, Math.min(100, Math.round(n)))
}

function severityFor(score: number): SkillSignal['severity'] {
  if (score < 40) return 'high'
  if (score < 60) return 'medium'
  return 'low'
}

/** Normalize AI / partial aspect rows into a full 6-aspect vector. */
export function normalizeAspects(
  raw: Array<{ id?: string; score?: number; evidence?: string }> | null | undefined,
  fallbackWeakness: string,
): PaperAspectScore[] {
  const byId = new Map<string, { score: number; evidence: string }>()
  for (const row of raw ?? []) {
    if (!row?.id || !ASPECT_IDS.includes(row.id as PaperAspectId)) continue
    byId.set(row.id, {
      score: clampScore(row.score ?? 50),
      evidence: (row.evidence ?? '').trim() || fallbackWeakness,
    })
  }

  return ASPECT_IDS.map((id) => {
    const hit = byId.get(id)
    // Without AI aspects, bias misconception/concept lower when a weakness is flagged.
    const defaultScore = id === 'misconception' || id === 'concept' ? 38 : id === 'presentation' ? 55 : 45
    return {
      id,
      label: ASPECT_LABELS[id],
      score: hit?.score ?? defaultScore,
      evidence: hit?.evidence ?? fallbackWeakness,
    }
  })
}

/** Map aspect scores → skill signals (weakest first). */
export function aspectsToSkills(aspects: PaperAspectScore[]): SkillSignal[] {
  return aspects
    .map((a) => {
      const code = ASPECT_TO_SKILL[a.id]
      return {
        code,
        title: SKILL_TITLES[code],
        score: a.score,
        severity: severityFor(a.score),
        evidence: a.evidence,
      }
    })
    .sort((a, b) => a.score - b.score)
}

function bankItem(skill: SkillSignal, index: number): RoadmapItem {
  const bank = ROADMAP_BANK[skill.code]
  return {
    id: `rm-${skill.code}-${index}`,
    dayStart: bank.dayStart,
    dayEnd: bank.dayEnd,
    kind: bank.kind,
    skillCode: skill.code,
    title: bank.title,
    detail: `${bank.detail} Focus: ${skill.evidence}`,
    exitCheck: bank.exitCheck,
    status: 'todo',
  }
}

export type ComposeRoadmapInput = {
  subject: string
  focusWeakness: string
  aspects: PaperAspectScore[]
  source: 'live' | 'offline'
  /** Injected clock — domain must not call Date.now(). */
  nowIso: string
  roadmapId?: string
}

/**
 * Build a 14-day roadmap from the weakest skills.
 * Uses a fixed content bank so pilot quality stays controllable.
 */
export function composeLearningRoadmap(input: ComposeRoadmapInput): LearningRoadmap {
  const skills = aspectsToSkills(input.aspects)
  const topWeak = skills.filter((s) => s.score < 70).slice(0, 3)
  const chosen = topWeak.length ? topWeak : skills.slice(0, 2)

  const items = chosen.map((s, i) => bankItem(s, i)).sort((a, b) => a.dayStart - b.dayStart)

  // Always close the loop with a re-scan.
  items.push({
    id: 'rm-rescan-final',
    dayStart: 13,
    dayEnd: 14,
    kind: 'rescan',
    skillCode: chosen[0]?.code ?? 'sci.concept.core',
    title: 'Re-scan a similar question',
    detail:
      'Upload a fresh practice answer on the same topic. Orbit will compare aspect scores to this baseline.',
    exitCheck: 'New paper evaluation with higher weak-aspect scores',
    status: 'todo',
  })

  const weakTitles = chosen.map((s) => s.title).join(', ')
  return {
    id: input.roadmapId ?? `roadmap-${input.nowIso}`,
    subject: input.subject,
    focusWeakness: input.focusWeakness,
    windowDays: 14,
    summaryForStudent: `Your biggest gap is “${input.focusWeakness}”. This 14-day plan works on: ${weakTitles}.`,
    summaryForParent: `Practice plan (not official marks): focus “${input.focusWeakness}”. Skills: ${weakTitles}.`,
    aspects: input.aspects,
    skills: chosen,
    items,
    source: input.source,
    createdAtIso: input.nowIso,
  }
}

/** Pilot offline science sheet — photosynthesis misconception. */
export function pilotScienceAspects(): PaperAspectScore[] {
  return normalizeAspects(
    [
      { id: 'concept', score: 35, evidence: 'Treats soil as the plant’s food source' },
      { id: 'method', score: 40, evidence: 'No word/chemical equation or conditions listed' },
      { id: 'terminology', score: 45, evidence: 'Missing chlorophyll / stomata / CO₂' },
      { id: 'application', score: 30, evidence: 'Cannot explain day vs night gas exchange' },
      { id: 'presentation', score: 55, evidence: 'Attempt present but diagram unlabeled' },
      { id: 'misconception', score: 25, evidence: 'Classic myth: plants get food from soil' },
    ],
    'Plants get food from soil',
  )
}

export function markRoadmapItemDone(roadmap: LearningRoadmap, itemId: string): LearningRoadmap {
  return {
    ...roadmap,
    items: roadmap.items.map((item) => (item.id === itemId ? { ...item, status: 'done' as const } : item)),
  }
}

export function roadmapProgress(roadmap: LearningRoadmap): { done: number; total: number; pct: number } {
  const total = roadmap.items.length
  const done = roadmap.items.filter((i) => i.status === 'done').length
  const pct = total === 0 ? 0 : Math.round((done / total) * 100)
  return { done, total, pct }
}
