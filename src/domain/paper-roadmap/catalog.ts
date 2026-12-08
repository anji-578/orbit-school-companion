import type { PaperAspectId, RoadmapItemKind, SkillCode } from './types'

export const ASPECT_LABELS: Record<PaperAspectId, string> = {
  concept: 'Concept accuracy',
  method: 'Method / working',
  terminology: 'Terminology',
  application: 'Application',
  presentation: 'Presentation',
  misconception: 'Misconception risk',
}

export const ASPECT_TO_SKILL: Record<PaperAspectId, SkillCode> = {
  concept: 'sci.concept.core',
  method: 'sci.method.working',
  terminology: 'sci.terms.vocab',
  application: 'sci.apply.transfer',
  presentation: 'sci.present.structure',
  misconception: 'sci.misconception.myth',
}

export const SKILL_TITLES: Record<SkillCode, string> = {
  'sci.concept.core': 'Core science idea',
  'sci.method.working': 'Working & method',
  'sci.terms.vocab': 'Scientific vocabulary',
  'sci.apply.transfer': 'Apply to new contexts',
  'sci.present.structure': 'Clear written structure',
  'sci.misconception.myth': 'Misconception repair',
}

/** Banked roadmap templates — pilot uses fixed content, not free-form AI essays. */
export const ROADMAP_BANK: Record<
  SkillCode,
  {
    kind: RoadmapItemKind
    title: string
    detail: string
    exitCheck: string
    dayStart: number
    dayEnd: number
  }
> = {
  'sci.misconception.myth': {
    kind: 'myth_bust',
    title: 'Myth-bust the wrong idea',
    detail:
      'Read a short card that contrasts the misconception with the correct science idea. Say the correct idea out loud once.',
    exitCheck: 'Answer 1 MCQ that traps the myth',
    dayStart: 1,
    dayEnd: 2,
  },
  'sci.concept.core': {
    kind: 'concept',
    title: 'Rebuild the core concept',
    detail:
      'Study the syllabus note / textbook section for this topic. Write a 4-line summary in your own words.',
    exitCheck: 'Self-check: explain the idea without looking',
    dayStart: 3,
    dayEnd: 4,
  },
  'sci.terms.vocab': {
    kind: 'drill',
    title: 'Lock key terms',
    detail: 'Make flashcards for 5 terms from the sheet. Match term → definition twice.',
    exitCheck: 'Score 4/5 on a quick term quiz',
    dayStart: 5,
    dayEnd: 6,
  },
  'sci.method.working': {
    kind: 'drill',
    title: 'Show full working',
    detail: 'Rewrite one practice answer with labeled steps, units/diagram labels, and a clear final line.',
    exitCheck: 'Photo of practice sheet with all steps visible',
    dayStart: 7,
    dayEnd: 9,
  },
  'sci.apply.transfer': {
    kind: 'transfer',
    title: 'Transfer to a new context',
    detail: 'Solve 3 short questions that use the same idea in a different story or setup.',
    exitCheck: 'Get at least 2 of 3 correct',
    dayStart: 10,
    dayEnd: 12,
  },
  'sci.present.structure': {
    kind: 'drill',
    title: 'Neat answer template',
    detail: 'Use a fixed template: Given → Idea → Steps → Answer. Copy it once for this topic.',
    exitCheck: 'One clean template page in notebook',
    dayStart: 5,
    dayEnd: 6,
  },
}
