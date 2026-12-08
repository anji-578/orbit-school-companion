import { describe, expect, it } from 'vitest'
import {
  aspectsToSkills,
  composeLearningRoadmap,
  markRoadmapItemDone,
  normalizeAspects,
  pilotScienceAspects,
  roadmapProgress,
} from './compose'

describe('paper roadmap compose', () => {
  it('normalizes six aspects and ranks weakest skills first', () => {
    const aspects = normalizeAspects(
      [
        { id: 'concept', score: 30, evidence: 'Wrong idea' },
        { id: 'method', score: 80, evidence: 'Steps ok' },
      ],
      'Wrong idea',
    )
    expect(aspects).toHaveLength(6)
    const skills = aspectsToSkills(aspects)
    expect(skills[0].score).toBeLessThanOrEqual(skills[1].score)
    expect(skills.some((s) => s.code === 'sci.concept.core')).toBe(true)
  })

  it('builds a 14-day banked roadmap ending in re-scan', () => {
    const aspects = pilotScienceAspects()
    const roadmap = composeLearningRoadmap({
      subject: 'Science',
      focusWeakness: 'Plants get food from soil',
      aspects,
      source: 'offline',
      nowIso: '2026-12-09T00:00:00.000Z',
      roadmapId: 'pilot-riya',
    })
    expect(roadmap.windowDays).toBe(14)
    expect(roadmap.items.length).toBeGreaterThanOrEqual(3)
    expect(roadmap.items[roadmap.items.length - 1].kind).toBe('rescan')
    expect(roadmap.summaryForStudent).toContain('Plants get food from soil')
  })

  it('marks items done and reports progress', () => {
    const roadmap = composeLearningRoadmap({
      subject: 'Science',
      focusWeakness: 'Gap',
      aspects: pilotScienceAspects(),
      source: 'offline',
      nowIso: '2026-12-09T00:00:00.000Z',
    })
    const first = roadmap.items[0]
    const next = markRoadmapItemDone(roadmap, first.id)
    expect(next.items[0].status).toBe('done')
    const prog = roadmapProgress(next)
    expect(prog.done).toBe(1)
    expect(prog.total).toBe(roadmap.items.length)
  })
})
