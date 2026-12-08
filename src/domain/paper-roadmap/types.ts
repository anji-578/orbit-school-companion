/** Pure domain types for paper eval → weakness → learning roadmap. */

export type PaperAspectId =
  'concept' | 'method' | 'terminology' | 'application' | 'presentation' | 'misconception'

export type PaperAspectScore = {
  id: PaperAspectId
  label: string
  /** 0–100 */
  score: number
  evidence: string
}

export type SkillCode =
  | 'sci.concept.core'
  | 'sci.method.working'
  | 'sci.terms.vocab'
  | 'sci.apply.transfer'
  | 'sci.present.structure'
  | 'sci.misconception.myth'

export type SkillSignal = {
  code: SkillCode
  title: string
  /** 0–100; lower = weaker */
  score: number
  severity: 'high' | 'medium' | 'low'
  evidence: string
}

export type RoadmapItemKind = 'myth_bust' | 'concept' | 'drill' | 'transfer' | 'rescan'

export type RoadmapItem = {
  id: string
  dayStart: number
  dayEnd: number
  kind: RoadmapItemKind
  skillCode: SkillCode
  title: string
  detail: string
  exitCheck: string
  status: 'todo' | 'done'
}

export type LearningRoadmap = {
  id: string
  subject: string
  focusWeakness: string
  windowDays: number
  summaryForStudent: string
  summaryForParent: string
  aspects: PaperAspectScore[]
  skills: SkillSignal[]
  items: RoadmapItem[]
  source: 'live' | 'offline'
  createdAtIso: string
}
