import type { AttendanceRecord, BroadcastMessage, CalendarEvent, HomeworkTask } from '../types'
import type { LinkedStudent } from './linkedStudent'
import type { TimetableByDay } from './timetableApi'

const CACHE_KEY = 'orbit-student-home-v1'
const CACHE_TTL_MS = 1000 * 60 * 60 * 12

export type StudentHomeCache = {
  savedAt: number
  userId: string
  linkedStudent: LinkedStudent | null
  linkedStudents: LinkedStudent[]
  classLinked: boolean
  tasks: HomeworkTask[]
  broadcasts: BroadcastMessage[]
  calendarEvents: CalendarEvent[]
  attendanceRecords: AttendanceRecord[]
  timetableByDay: TimetableByDay
  studyScore: number
  studentName: string
  studentGrade: string
  totalXp?: number
  unlockedBadges?: string[]
}

export function readStudentHomeCache(userId: string | null | undefined): StudentHomeCache | null {
  if (!userId) return null
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StudentHomeCache
    if (!parsed?.userId || parsed.userId !== userId) return null
    if (!parsed.savedAt || Date.now() - parsed.savedAt > CACHE_TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

export function writeStudentHomeCache(cache: Omit<StudentHomeCache, 'savedAt'>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cache, savedAt: Date.now() }))
  } catch {
    /* quota */
  }
}

export function clearStudentHomeCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    /* ignore */
  }
}
