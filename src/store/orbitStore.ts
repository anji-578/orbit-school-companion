import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  initialAttendance,
  initialBroadcasts,
  initialCalendar,
  initialCandidates,
  initialCurriculum,
  initialFees,
  initialFleet,
  initialGrades,
  initialLeaves,
  initialNotifications,
  initialPaymentHistory,
  initialRoster,
  initialTasks,
  schoolTeachers,
  initialStudentProfile,
  initialTeacherAcademicProfile,
  initialCompetitions,
  initialCompetitionEnrollments,
} from '../data/demo'
import { computeStudyScore } from '../lib/studyScore'
import { emptyGkProgress } from '../lib/gkProgress'
import { deleteConfidentialDoc, listConfidentialDocs, uploadConfidentialDoc } from '../lib/confidentialDocs'
import { dispatchRemoteAlert, eventTypeFromNotification } from '../lib/alerts'
import { isPilotDemoEmail, resolveClassLinked } from '../lib/classLink'
import {
  DEMO_TEACHER_CLASSES,
  classLabelsMatch,
  clearTeacherActiveClass,
  fetchSchoolPolicy,
  readTeacherActiveClass,
  resolveClassLabel,
  resolveSchoolId,
  writeTeacherActiveClass,
} from '../lib/schoolPolicy'
import { fetchTeacherClasses } from '../lib/teacherClassesApi'
import {
  childFirstName,
  fetchLinkedStudent,
  fetchLinkedStudents,
  pickActiveStudent,
  setActiveStudentIdPreference,
  type LinkedStudent,
} from '../lib/linkedStudent'
import {
  busRowsToFleet,
  fetchBusRoutes,
  fetchHiringApplications,
  scheduleHiringInterview,
} from '../lib/opsSurfacesApi'
import {
  currentDayCode,
  fetchTimetableByDay,
  getLocalTimetable,
  saveTimetableWeek,
  type TimetableByDay,
} from '../lib/timetableApi'
import { withSample, timetableHasSlots } from '../lib/sampleData'
import { fetchStaffDirectory } from '../lib/staffApi'
import { isSupabaseConfigured } from '../lib/supabase'
import { demoFixturesEnabled } from '@/shared/config/env'
import { demoLocalAward, fetchXpProjection, recordAndAwardXp } from '@/services/xp/award'
import type { XpEventType } from '@/domain/xp/rules'
import {
  fetchBroadcasts,
  fetchCalendarEvents,
  fetchHomeworkTasks,
  loadSchoolOpsSnapshot,
} from '../lib/schoolOpsApi'
import { getCachedAuthUser } from '../lib/authSession'
import { claimDemoLinks, fetchAttendanceHistory, fetchRosterWithTodayAttendance } from '../lib/attendanceApi'
import { readStudentHomeCache, writeStudentHomeCache } from '../lib/studentHomeCache'
import { startAttendanceQueueSync } from '../lib/attendanceQueue'
import { fetchStudentGrades, saveStudentGrades } from '../lib/gradesApi'
import {
  deleteSyllabusNoteFile,
  fetchSyllabusState,
  mergeCurriculum,
  saveSyllabusState,
  uploadSyllabusNoteFile,
} from '../lib/syllabusApi'
import { withSyllabusLearningLinks } from '../lib/syllabusLinks'
import { friendlyError } from '../lib/errors'
import { attendancePercent, homeworkPercent } from './orbitHelpers'
import { createAttendanceActions } from './attendanceActions'
import { createPaymentActions } from './paymentActions'
import { createSchoolOpsActions } from './schoolOpsActions'

export { chapterProgress, curriculumProgress } from './orbitHelpers'
import {
  fetchAppNotifications,
  insertAppNotification,
  markAllAppNotificationsRead,
  markAppNotificationRead,
} from '../lib/notificationsApi'
import { evaluatePaperCoach, fileToVisionPayload, getDemoInsight } from '../lib/paperCoach'
import {
  composeLearningRoadmap,
  markRoadmapItemDone,
  normalizeAspects,
  type LearningRoadmap,
} from '@/domain/paper-roadmap'
import type {
  AttendanceRecord,
  BroadcastMessage,
  CalendarEvent,
  Candidate,
  FeeItem,
  FleetBus,
  HomeworkTask,
  Lang,
  LeaveRequest,
  LeaveStatus,
  NotificationItem,
  PaperCoachInsight,
  PaymentMethod,
  PaymentReceipt,
  PaymentRecord,
  PaymentSubmission,
  QuizPayload,
  Role,
  RosterStudent,
  ScanStep,
  ScanTarget,
  SchoolPaymentSettings,
  StudentGrade,
  SyllabusChapter,
  TeacherProfile,
  ThemeMode,
  StudentAcademicProfile,
  OrbitCompetition,
  CompetitionEnrollment,
  GkDifficulty,
  GkQuizProgress,
  ConfidentialDocument,
  ConfidentialDocCategory,
  TeacherAcademicProfile,
} from '../types'

interface OrbitState {
  role: Role
  lang: Lang
  theme: ThemeMode
  activeTab: string
  mobileMenuOpen: boolean
  mobileSimulator: boolean
  notifOpen: boolean
  toast: string | null

  attendanceRecords: AttendanceRecord[]
  tasks: HomeworkTask[]
  studentGrades: StudentGrade[]
  roster: RosterStudent[]
  unlockedBadges: string[]
  totalXp: number

  studentProfile: StudentAcademicProfile
  competitions: OrbitCompetition[]
  competitionEnrollments: CompetitionEnrollment[]
  gkProgress: GkQuizProgress
  confidentialDocs: ConfidentialDocument[]
  teacherClasses: string[]
  teacherActiveClass: string
  teacherAcademicProfile: TeacherAcademicProfile

  fees: FeeItem[]
  feesHasMore: boolean
  paymentHistory: PaymentRecord[]
  outstandingFees: number
  paymentMethod: PaymentMethod
  paymentProcessing: boolean
  paymentReceipt: PaymentReceipt | null
  upiId: string
  schoolPaymentSettings: SchoolPaymentSettings
  paymentSubmissions: PaymentSubmission[]

  broadcasts: BroadcastMessage[]
  calendarEvents: CalendarEvent[]
  leaves: LeaveRequest[]
  curriculum: SyllabusChapter[]
  timetableByDay: TimetableByDay
  teachers: TeacherProfile[]
  candidates: Candidate[]
  fleet: FleetBus[]
  notifications: NotificationItem[]
  /** True when at least one list is showing local/sample fill for demos. */
  showingSampleData: boolean
  busPosition: number
  busReachedSchool: boolean

  aiPrompt: string
  aiResponse: string
  aiLoading: boolean
  aiSource: 'live' | 'offline' | null
  quizMode: boolean
  activeQuiz: QuizPayload | null
  selectedAnswers: Record<number, number>
  quizScore: number | null
  isListening: boolean
  isSpeaking: boolean

  scanStep: ScanStep
  scanTarget: ScanTarget
  scanModel: string
  scanConfidence: number
  scanInsight: PaperCoachInsight | null
  scanPreviewUrl: string | null
  scanError: string | null
  remediationMarkdown: string
  remediationLoading: boolean
  remediationSource: 'live' | 'offline' | null
  selectedValidationAnswer: number | null
  validationSubmitted: boolean
  /** 14-day plan built from paper aspects (AI eval → weakness → roadmap). */
  learningRoadmap: LearningRoadmap | null

  selectedGanttDay: string
  selectedLifecycleSubject: string
  selectedLifecycleMetric: 'marks' | 'ranks'

  studyScore: number
  classLinked: boolean
  /** Resolved child for parent/student views; null when unlinked. */
  linkedStudent: LinkedStudent | null
  /** All linked children (parent multi-child). */
  linkedStudents: LinkedStudent[]
  /** True when Supabase is configured — empty remote arrays must not fall back to demo seed. */
  usingCloudData: boolean
  getAttendancePercent: () => number
  setActiveChild: (studentId: string) => Promise<void>

  setRole: (role: Role) => void
  setTeacherActiveClass: (classLabel: string) => Promise<void>
  loadTeacherClasses: () => Promise<void>
  updateTeacherAcademicProfile: (profile: Partial<TeacherAcademicProfile>) => void
  setLang: (lang: Lang) => void
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  largerText: boolean
  reduceMotion: boolean
  privacyProfile: 'school' | 'teachers' | 'private'
  setLargerText: (value: boolean) => void
  setReduceMotion: (value: boolean) => void
  setPrivacyProfile: (value: 'school' | 'teachers' | 'private') => void
  clearSensitiveSession: () => void
  setActiveTab: (tab: string) => void
  setMobileMenuOpen: (open: boolean) => void
  setMobileSimulator: (open: boolean) => void
  setNotifOpen: (open: boolean) => void
  triggerToast: (message: string) => void
  clearToast: () => void

  pushNotification: (n: Omit<NotificationItem, 'id' | 'time' | 'unread'> & { unread?: boolean }) => void
  markNotificationRead: (id: number) => void
  markAllNotificationsRead: () => void

  toggleRosterPresent: (id: string) => void
  markAllRosterPresent: () => void
  broadcastAbsentees: () => void
  toggleTask: (id: number) => void
  assignHomework: (input: {
    subject: string
    task: string
    due: string
    xp: number
    difficulty: HomeworkTask['difficulty']
  }) => void
  updateGrade: (id: string, patch: Partial<StudentGrade>) => void
  saveGrades: () => void

  setPaymentMethod: (m: PaymentMethod) => void
  setUpiId: (v: string) => void
  nudgeFeeParents: () => void
  setSchoolPaymentSettings: (patch: Partial<SchoolPaymentSettings>) => void
  loadPaymentWorkspace: () => Promise<void>
  loadMoreFees: () => Promise<void>
  hydrateFromSupabase: () => Promise<void>
  hydrateStudentFromSupabase: () => Promise<void>
  refreshNotifications: () => Promise<void>
  submitUtrPayment: (input: {
    amount: number
    utr: string
    paidOn: string
    note: string
    payerName: string
    userId?: string
  }) => Promise<boolean>
  reviewUtrPayment: (id: string, status: 'Verified' | 'Rejected', reviewerId?: string) => Promise<void>
  persistSchoolPaymentSettings: () => Promise<void>

  submitLeave: (date: string, reason: string, teacherName?: string) => void
  setLeaveStatus: (id: number, status: LeaveStatus) => void
  toggleSyllabusSubtopic: (chapterId: string, subtopicId: string) => void
  uploadSyllabusNote: (chapterId: string, subtopicId: string, file: File) => Promise<void>
  clearSyllabusNote: (chapterId: string, subtopicId: string) => void
  updateSyllabusLinks: (
    chapterId: string,
    subtopicId: string,
    links: { youtubeUrl?: string; revisionNotesUrl?: string },
  ) => void
  submitBroadcast: (title: string, target: string, content: string) => void
  addCalendarEvent: (title: string, category: CalendarEvent['category'], date: string) => void
  scheduleInterview: (id: string | number) => void

  tickBus: () => void
  resetDemoData: () => void

  setAiPrompt: (v: string) => void
  setAiLoading: (v: boolean) => void
  setAiResult: (text: string, source: 'live' | 'offline') => void
  setQuiz: (quiz: QuizPayload | null, source?: 'live' | 'offline') => void
  setSelectedAnswer: (qIdx: number, optIdx: number) => void
  submitQuiz: () => void
  setListening: (v: boolean) => void
  setSpeaking: (v: boolean) => void
  clearAiPanel: () => void

  startScan: (target: ScanTarget) => void
  evaluatePaperScan: (target: ScanTarget, file: File) => Promise<void>
  finishScanEvaluation: () => void
  setRemediation: (md: string, source: 'live' | 'offline') => void
  setRemediationLoading: (v: boolean) => void
  setScanStep: (step: ScanStep) => void
  setValidationAnswer: (idx: number | null) => void
  submitValidation: () => void
  resetScanner: () => void
  completeRoadmapItem: (itemId: string) => void

  setGanttDay: (day: string) => void
  saveTimetable: (className: string, week: TimetableByDay) => Promise<boolean>
  setLifecycleSubject: (key: string) => void
  setLifecycleMetric: (m: 'marks' | 'ranks') => void
  /** Server projection only — never invent XP/badges on the client. */
  setGamificationProjection: (totalXp: number, unlockedBadges: string[]) => void

  updateStudentProfile: (profile: Partial<StudentAcademicProfile>) => void
  registerForCompetition: (competitionId: string) => void
  payForCompetition: (competitionId: string) => void
  completeCompetition: (competitionId: string, rank: number) => void
  recordGkRound: (level: GkDifficulty, score: number, total: number, passed: boolean) => void
  loadConfidentialDocs: () => Promise<void>
  addConfidentialDoc: (file: File, title: string, category: ConfidentialDocCategory) => Promise<boolean>
  removeConfidentialDoc: (id: string) => Promise<boolean>
  startTask: (id: number) => void
}

let toastTimer: ReturnType<typeof setTimeout> | null = null

function roadmapFromInsight(insight: PaperCoachInsight): LearningRoadmap {
  const aspects =
    insight.aspects && insight.aspects.length
      ? insight.aspects
      : normalizeAspects(null, insight.flaggedWeakness)
  return composeLearningRoadmap({
    subject: insight.subject,
    focusWeakness: insight.flaggedWeakness,
    aspects,
    source: insight.source,
    nowIso: new Date().toISOString(),
  })
}

async function awardXpEvent(
  get: () => {
    linkedStudent: { id: string } | null
    totalXp: number
    unlockedBadges: string[]
    setGamificationProjection: (xp: number, badges: string[]) => void
  },
  eventType: XpEventType,
  refId?: string,
) {
  const studentId = get().linkedStudent?.id
  if (studentId) {
    const snap = await recordAndAwardXp({ studentId, eventType, refId })
    if (snap) {
      get().setGamificationProjection(snap.totalXp, snap.unlockedBadges)
      return
    }
  }
  if (demoFixturesEnabled()) {
    const next = demoLocalAward({ totalXp: get().totalXp, unlockedBadges: get().unlockedBadges }, eventType)
    get().setGamificationProjection(next.totalXp, next.unlockedBadges)
  }
}

export const useOrbitStore = create<OrbitState>()(
  persist(
    (set, get) => ({
      role: 'student',
      lang: 'en',
      theme: 'dark',
      largerText: false,
      reduceMotion: false,
      privacyProfile: 'school',
      activeTab: 'dashboard',
      mobileMenuOpen: false,
      mobileSimulator: false,
      notifOpen: false,
      toast: null,

      attendanceRecords: initialAttendance,
      tasks: initialTasks,
      studentGrades: initialGrades,
      roster: initialRoster,
      unlockedBadges: [],
      totalXp: 0,

      studentProfile: initialStudentProfile,
      competitions: initialCompetitions,
      competitionEnrollments: initialCompetitionEnrollments,
      gkProgress: emptyGkProgress(),
      confidentialDocs: [],
      teacherClasses: [...DEMO_TEACHER_CLASSES],
      teacherActiveClass: readTeacherActiveClass() || DEMO_TEACHER_CLASSES[0],
      teacherAcademicProfile: initialTeacherAcademicProfile,

      fees: initialFees,
      feesHasMore: false,
      paymentHistory: initialPaymentHistory,
      outstandingFees: 42500,
      paymentMethod: 'upi',
      paymentProcessing: false,
      paymentReceipt: null,
      upiId: '',
      schoolPaymentSettings: {
        upiId: 'sunrise.school@oksbi',
        accountName: 'Sunrise Public School',
        bankName: 'Demo Bank',
        ifsc: '',
        instructions: 'Pay the exact outstanding amount via UPI, then submit the UTR here. ₹0 gateway fee.',
      },
      paymentSubmissions: [],

      broadcasts: initialBroadcasts,
      calendarEvents: initialCalendar,
      leaves: initialLeaves,
      curriculum: withSyllabusLearningLinks(initialCurriculum),
      timetableByDay: getLocalTimetable(),
      teachers: schoolTeachers,
      candidates: initialCandidates,
      fleet: initialFleet,
      notifications: initialNotifications,
      showingSampleData: true,

      busPosition: 40,
      busReachedSchool: false,

      aiPrompt: "Explain Newton's Second Law with a simple sports analogy",
      aiResponse: '',
      aiLoading: false,
      aiSource: null,
      quizMode: false,
      activeQuiz: null,
      selectedAnswers: {},
      quizScore: null,
      isListening: false,
      isSpeaking: false,

      scanStep: 'select',
      scanTarget: 'chemistry',
      scanModel: 'Gemini Flash (coach)',
      scanConfidence: 82,
      scanInsight: null,
      scanPreviewUrl: null,
      scanError: null,
      remediationMarkdown: '',
      remediationLoading: false,
      remediationSource: null,
      selectedValidationAnswer: null,
      validationSubmitted: false,
      learningRoadmap: null,

      selectedGanttDay: currentDayCode(),
      selectedLifecycleSubject: 'chemLabSubject',
      selectedLifecycleMetric: 'marks',

      studyScore: computeStudyScore(attendancePercent(initialAttendance), homeworkPercent(initialTasks)),
      classLinked: true,
      linkedStudent: null,
      linkedStudents: [],
      usingCloudData: false,

      getAttendancePercent: () => attendancePercent(get().attendanceRecords),

      setRole: (role) => {
        if (role !== 'teacher') clearTeacherActiveClass()
        set({ role, activeTab: 'dashboard', mobileMenuOpen: false, notifOpen: false })
      },

      setTeacherActiveClass: async (classLabel) => {
        const label = classLabel.trim()
        if (!label) return
        writeTeacherActiveClass(label)
        set({ teacherActiveClass: label })
        const role = get().role
        if (role === 'teacher') {
          if (isSupabaseConfigured()) {
            const roster = await fetchRosterWithTodayAttendance({ activeClassOnly: true })
            if (roster.length) {
              set({ roster })
            } else {
              // Demo / empty cloud: filter local sample roster by class
              set({
                roster: initialRoster.filter((r) => classLabelsMatch(r.classLabel, label)),
              })
            }
          } else {
            set({
              roster: initialRoster.filter((r) => classLabelsMatch(r.classLabel, label)),
            })
          }
          get().triggerToast(`Switched to ${label}`)
        }
      },

      loadTeacherClasses: async () => {
        const remote = await fetchTeacherClasses()
        const user = await getCachedAuthUser()
        const mine = remote
          .filter((row) => !user?.id || row.teacherProfileId === user.id)
          .map((row) =>
            [row.className, row.section]
              .filter(Boolean)
              .join('-')
              .replace(/\s*-\s*/g, '-'),
          )
          .filter(Boolean)
        const unique = [...new Set(mine.length ? mine : [...DEMO_TEACHER_CLASSES])]
        const stored = readTeacherActiveClass()
        const active =
          (stored && unique.some((c) => classLabelsMatch(c, stored)) && stored) ||
          unique[0] ||
          DEMO_TEACHER_CLASSES[0]
        writeTeacherActiveClass(active)
        set((s) => ({
          teacherClasses: unique,
          teacherActiveClass: active,
          teacherAcademicProfile: {
            ...s.teacherAcademicProfile,
            classes: unique,
          },
        }))
      },

      updateTeacherAcademicProfile: (profile) =>
        set((s) => {
          const next = { ...s.teacherAcademicProfile, ...profile }
          const classes = next.classes.length ? next.classes : s.teacherClasses
          return {
            teacherAcademicProfile: next,
            teacherClasses: classes,
          }
        }),

      setLang: (lang) => set({ lang }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((s) => ({
          theme: s.theme === 'dark' ? 'light' : s.theme === 'light' ? 'system' : 'dark',
        })),
      setLargerText: (largerText) => set({ largerText }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setPrivacyProfile: (privacyProfile) => set({ privacyProfile }),
      clearSensitiveSession: () =>
        set({
          linkedStudent: null,
          linkedStudents: [],
          classLinked: false,
          tasks: [],
          attendanceRecords: [],
          studentGrades: [],
          notifications: [],
          broadcasts: [],
          calendarEvents: [],
          curriculum: [],
          timetableByDay: {},
          competitions: [],
          competitionEnrollments: [],
          teachers: [],
          totalXp: 0,
          unlockedBadges: [],
          studentProfile: initialStudentProfile,
          gkProgress: emptyGkProgress(),
          confidentialDocs: [],
          studyScore: 0,
          usingCloudData: false,
        }),
      setActiveTab: (activeTab) => set({ activeTab, mobileMenuOpen: false }),
      setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
      setMobileSimulator: (mobileSimulator) => set({ mobileSimulator }),
      setNotifOpen: (notifOpen) => set({ notifOpen }),

      triggerToast: (message) => {
        if (toastTimer) clearTimeout(toastTimer)
        set({ toast: message })
        toastTimer = setTimeout(() => set({ toast: null }), 4200)
      },
      clearToast: () => set({ toast: null }),

      pushNotification: (n) => {
        const localId = Date.now()
        set((s) => ({
          notifications: [
            {
              id: localId,
              time: 'Just now',
              unread: n.unread ?? true,
              role: n.role,
              title: n.title,
              body: n.body,
              studentId: n.studentId,
            },
            ...s.notifications,
          ],
        }))
        const eventType = eventTypeFromNotification(n.title, n.body)
        void insertAppNotification({
          title: n.title,
          body: n.body,
          role: n.role,
          eventType,
          studentId: n.studentId,
        }).then((remoteId) => {
          if (remoteId) {
            set((s) => ({
              notifications: s.notifications.map((item) =>
                item.id === localId ? { ...item, id: remoteId } : item,
              ),
            }))
          }
        })
        dispatchRemoteAlert({
          eventType,
          title: n.title,
          body: n.body,
          role: n.role,
          studentId: n.studentId,
        })
      },

      markNotificationRead: (id) => {
        set((s) => ({
          notifications: s.notifications.map((n) => (n.id === id ? { ...n, unread: false } : n)),
        }))
        void markAppNotificationRead(id)
      },

      markAllNotificationsRead: () => {
        set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, unread: false })) }))
        void markAllAppNotificationsRead()
      },

      refreshNotifications: async () => {
        if (!isSupabaseConfigured()) return
        const remote = await fetchAppNotifications()
        if (!remote.length) return
        set((s) => {
          const localOnly = s.notifications.filter((n) => !remote.some((r) => r.id === n.id))
          const merged = [...remote, ...localOnly].slice(0, 50)
          return { notifications: merged }
        })
      },

      ...createAttendanceActions(set, get),
      ...createSchoolOpsActions(set, get),

      updateGrade: (id, patch) =>
        set((s) => ({
          studentGrades: s.studentGrades.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        })),

      saveGrades: () => {
        const grades = get().studentGrades
        void saveStudentGrades(grades).then((result) => {
          if (!result.ok) {
            get().triggerToast(friendlyError(result.error ?? 'Could not save marks to cloud.'))
            return
          }
          const childId = get().linkedStudent?.id
          get().pushNotification({
            role: 'student',
            title: 'Marks updated',
            body: 'Your teacher saved new midterm scores and diagnostic notes.',
            studentId: childId,
          })
          get().pushNotification({
            role: 'parent',
            title: 'Report card updated',
            body: `${childFirstName(get().linkedStudent)}'s marks and teacher comments were updated.`,
            studentId: childId,
          })
          get().triggerToast('Marks saved and synced to Student + Parent portals.')
        })
      },

      ...createPaymentActions(set, get),

      setActiveChild: async (studentId) => {
        const match = get().linkedStudents.find((s) => s.id === studentId)
        if (!match) return
        setActiveStudentIdPreference(studentId)
        set({ linkedStudent: match })
        const [ops, attendanceRecords, studentGrades] = await Promise.all([
          loadSchoolOpsSnapshot(studentId),
          fetchAttendanceHistory(20, studentId),
          fetchStudentGrades(studentId),
          get().loadPaymentWorkspace(),
        ])
        const tasks = withSample(ops.tasks, [])
        const nextAttendance = withSample(attendanceRecords, [])
        const nextGrades = withSample(studentGrades, [])
        set({
          linkedStudent: match,
          tasks,
          attendanceRecords: nextAttendance,
          studentGrades: nextGrades,
          studyScore: computeStudyScore(attendancePercent(nextAttendance), homeworkPercent(tasks)),
        })
        const first = match.displayName.split(/\s+/).filter(Boolean)[0] || match.displayName
        get().triggerToast(`Viewing ${first}'s data`)
      },

      hydrateFromSupabase: async () => {
        const cloud = isSupabaseConfigured()
        const cachedUser = await getCachedAuthUser()
        const sessionEmail = cachedUser?.email ?? ''
        const emailLower = sessionEmail.toLowerCase()
        const role = get().role

        const isDemoOrbit = emailLower.endsWith('@orbit.app') && !emailLower.endsWith('@pilot100.orbit.app')
        // Demo only: claim creates parent/student links. Never block real school accounts.
        const claimPromise = isDemoOrbit ? claimDemoLinks() : Promise.resolve()
        void resolveSchoolId()

        await Promise.all([
          claimPromise,
          fetchSchoolPolicy(),
          role === 'teacher' ? get().loadTeacherClasses() : Promise.resolve(),
        ])

        const [classLinked, linkedStudents] = await Promise.all([
          resolveClassLinked(sessionEmail, role),
          fetchLinkedStudents(sessionEmail, role),
        ])
        const linkedStudent =
          pickActiveStudent(linkedStudents) ?? (await fetchLinkedStudent(sessionEmail, role))

        // Paint linked identity before the heavy fan-out.
        set({
          usingCloudData: cloud,
          classLinked,
          linkedStudent,
          linkedStudents,
        })

        const timetableClass = resolveClassLabel({
          linkedClassName: linkedStudent?.className,
          linkedSection: linkedStudent?.section,
          ignoreTeacherFocus: role === 'student' || role === 'parent' || role === 'school',
        })
        const [
          ops,
          roster,
          attendanceRecords,
          studentGrades,
          remoteSyllabus,
          timetableByDay,
          teachers,
          busRoutes,
          hiring,
        ] = await Promise.all([
          loadSchoolOpsSnapshot(linkedStudent?.id),
          fetchRosterWithTodayAttendance({
            activeClassOnly: role === 'teacher',
            includeInactive: role === 'school',
          }),
          fetchAttendanceHistory(20, linkedStudent?.id),
          // Teachers/school need the class roster grades; parents/students are scoped to the linked child.
          fetchStudentGrades(role === 'parent' || role === 'student' ? linkedStudent?.id : undefined),
          fetchSyllabusState(),
          fetchTimetableByDay(timetableClass),
          fetchStaffDirectory(),
          fetchBusRoutes(),
          role === 'teacher' || role === 'school' ? fetchHiringApplications() : Promise.resolve([]),
          get().loadPaymentWorkspace(),
          get().refreshNotifications(),
        ])
        startAttendanceQueueSync((result) => {
          if (result.flushed > 0) {
            get().triggerToast(`Synced ${result.flushed} offline attendance mark(s).`)
            void get().hydrateFromSupabase()
          }
        })
        set((s) => {
          const tasks = withSample(ops.tasks, initialTasks)
          const leaves = withSample(ops.leaves, initialLeaves)
          const broadcasts = withSample(ops.broadcasts, initialBroadcasts)
          const calendarEvents = withSample(ops.calendarEvents, initialCalendar)
          let nextRoster = withSample(roster, initialRoster)
          if (role === 'teacher' && (!roster.length || !cloud)) {
            const focused = s.teacherActiveClass
            const filtered = nextRoster.filter((r) => classLabelsMatch(r.classLabel, focused))
            if (filtered.length) nextRoster = filtered
          }
          const nextAttendance = withSample(attendanceRecords, initialAttendance)
          const nextGrades = withSample(studentGrades, initialGrades)
          const nextTeachers = withSample(teachers, schoolTeachers)
          const nextTimetable = timetableHasSlots(timetableByDay)
            ? timetableByDay
            : cloud
              ? timetableByDay
              : getLocalTimetable()
          const curriculumBase =
            cloud && !remoteSyllabus?.length
              ? initialCurriculum
              : s.curriculum.length
                ? s.curriculum
                : initialCurriculum
          const curriculum = withSyllabusLearningLinks(mergeCurriculum(remoteSyllabus, curriculumBase))

          const usedSample =
            !cloud &&
            (!ops.tasks?.length ||
              !ops.leaves?.length ||
              !ops.broadcasts?.length ||
              !ops.calendarEvents?.length ||
              !roster.length ||
              !attendanceRecords.length ||
              !studentGrades.length ||
              !teachers.length ||
              !timetableHasSlots(timetableByDay))

          const nextFleet = busRoutes.length ? busRowsToFleet(busRoutes) : withSample([], initialFleet)
          const nextCandidates = hiring.length ? hiring : withSample([], initialCandidates)
          const primaryBus = busRoutes.find((b) => b.id === 'bus_14') || busRoutes[0]

          const linkedClass =
            linkedStudent?.className && linkedStudent.section
              ? `${linkedStudent.className}-${linkedStudent.section}`
              : linkedStudent?.className || ''
          const nextStudentProfile =
            role === 'student' && linkedStudent
              ? {
                  ...s.studentProfile,
                  name: linkedStudent.displayName,
                  grade: linkedClass || s.studentProfile.grade,
                  school: s.studentProfile.school,
                }
              : s.studentProfile
          const nextCompetitions = s.competitions?.length ? s.competitions : initialCompetitions

          return {
            usingCloudData: cloud,
            showingSampleData: usedSample,
            classLinked,
            linkedStudent,
            linkedStudents,
            tasks,
            leaves,
            broadcasts,
            calendarEvents,
            roster: nextRoster,
            attendanceRecords: nextAttendance,
            studentGrades: nextGrades,
            teachers: nextTeachers,
            curriculum,
            timetableByDay: nextTimetable ?? s.timetableByDay,
            fleet: nextFleet.length ? nextFleet : cloud ? [] : s.fleet,
            candidates: nextCandidates.length ? nextCandidates : cloud ? [] : s.candidates,
            busReachedSchool: primaryBus?.status === 'at_school' ? true : s.busReachedSchool,
            busPosition: primaryBus
              ? primaryBus.status === 'at_school'
                ? 92
                : primaryBus.status === 'en_route'
                  ? 55
                  : 12
              : s.busPosition,
            studyScore: computeStudyScore(attendancePercent(nextAttendance), homeworkPercent(tasks)),
            studentProfile: nextStudentProfile,
            competitions: nextCompetitions,
          }
        })
        const sid = get().linkedStudent?.id
        if (sid) {
          void fetchXpProjection(sid).then((xp) => {
            if (xp) get().setGamificationProjection(xp.totalXp, xp.unlockedBadges)
          })
        }
      },

      hydrateStudentFromSupabase: async () => {
        const cloud = isSupabaseConfigured()
        // Local session only — avoid repeated Auth-server getUser() round-trips on mobile.
        const cachedUser = await getCachedAuthUser()
        const sessionEmail = cachedUser?.email ?? ''
        const emailLower = sessionEmail.toLowerCase()
        const userId = cachedUser?.id ?? ''

        // Stale-while-revalidate: paint last successful Home immediately, then refresh.
        const homeCache = readStudentHomeCache(userId)
        if (homeCache) {
          set((s) => ({
            usingCloudData: cloud,
            showingSampleData: !cloud,
            classLinked: homeCache.classLinked,
            linkedStudent: homeCache.linkedStudent,
            linkedStudents: homeCache.linkedStudents,
            tasks: homeCache.tasks,
            broadcasts: homeCache.broadcasts,
            calendarEvents: homeCache.calendarEvents,
            attendanceRecords: homeCache.attendanceRecords,
            timetableByDay: homeCache.timetableByDay,
            studyScore: homeCache.studyScore,
            studentProfile: {
              ...s.studentProfile,
              name: homeCache.studentName || s.studentProfile.name,
              grade: homeCache.studentGrade || s.studentProfile.grade,
            },
            ...(homeCache.totalXp != null
              ? { totalXp: homeCache.totalXp, unlockedBadges: homeCache.unlockedBadges ?? s.unlockedBadges }
              : {}),
          }))
        }

        // Demo claim only when we have no cached/linked student yet — never block warm opens.
        const isDemoOrbit = emailLower.endsWith('@orbit.app') && !emailLower.endsWith('@pilot100.orbit.app')
        if (isDemoOrbit && !homeCache?.linkedStudent) {
          await claimDemoLinks()
        } else if (isDemoOrbit) {
          void claimDemoLinks()
        }
        void fetchSchoolPolicy()
        void resolveSchoolId()

        const linkedStudents = await fetchLinkedStudents(sessionEmail, 'student')
        const linkedStudent = pickActiveStudent(linkedStudents) ?? linkedStudents[0] ?? null
        const classLinked = Boolean(linkedStudent) || isPilotDemoEmail(sessionEmail)
        const timetableClass = resolveClassLabel({
          linkedClassName: linkedStudent?.className,
          linkedSection: linkedStudent?.section,
          ignoreTeacherFocus: true,
        })
        const linkedClass =
          linkedStudent?.className && linkedStudent.section
            ? `${linkedStudent.className}-${linkedStudent.section}`
            : linkedStudent?.className || ''

        // Phase 1 — identity (skip if cache already painted the same student).
        if (!homeCache?.linkedStudent || homeCache.linkedStudent.id !== linkedStudent?.id) {
          set((s) => ({
            usingCloudData: cloud,
            showingSampleData: !cloud,
            classLinked,
            linkedStudent,
            linkedStudents,
            studentProfile: linkedStudent
              ? {
                  ...s.studentProfile,
                  name: linkedStudent.displayName,
                  grade: linkedClass || s.studentProfile.grade,
                }
              : s.studentProfile,
          }))
        }

        const studentId = linkedStudent?.id

        // Phase 2 — only widgets that drive Home (homework / attendance / timetable).
        const [remoteTasks, attendanceRecords, timetableByDay] = await Promise.all([
          fetchHomeworkTasks(studentId, timetableClass),
          fetchAttendanceHistory(20, studentId),
          fetchTimetableByDay(timetableClass),
        ])

        const tasks = withSample(remoteTasks, initialTasks)
        const nextAttendance = withSample(attendanceRecords, initialAttendance)
        const nextTimetable = timetableHasSlots(timetableByDay)
          ? timetableByDay
          : cloud
            ? timetableByDay
            : getLocalTimetable()
        const studyScore = computeStudyScore(attendancePercent(nextAttendance), homeworkPercent(tasks))
        const resolvedTimetable = nextTimetable ?? get().timetableByDay

        set({
          tasks,
          attendanceRecords: nextAttendance,
          timetableByDay: resolvedTimetable,
          studyScore,
          classLinked,
          linkedStudent,
          linkedStudents,
        })

        if (userId) {
          writeStudentHomeCache({
            userId,
            linkedStudent,
            linkedStudents,
            classLinked,
            tasks,
            broadcasts: get().broadcasts,
            calendarEvents: get().calendarEvents,
            attendanceRecords: nextAttendance,
            timetableByDay: resolvedTimetable,
            studyScore,
            studentName: linkedStudent?.displayName || get().studentProfile.name,
            studentGrade: linkedClass || get().studentProfile.grade,
            totalXp: get().totalXp,
            unlockedBadges: get().unlockedBadges,
          })
        }

        // Phase 3 — deferred: announcements / syllabus / notifications / XP.
        void Promise.all([
          fetchBroadcasts(),
          fetchCalendarEvents(),
          fetchSyllabusState(),
          get().refreshNotifications(),
          studentId ? fetchXpProjection(studentId) : Promise.resolve(null),
        ]).then(([remoteBroadcasts, remoteCalendar, remoteSyllabus, , xp]) => {
          const broadcasts = withSample(remoteBroadcasts, initialBroadcasts)
          const calendarEvents = withSample(remoteCalendar, initialCalendar)
          set((s) => {
            const curriculumBase = cloud ? [] : s.curriculum.length ? s.curriculum : []
            return {
              broadcasts,
              calendarEvents,
              curriculum: withSyllabusLearningLinks(mergeCurriculum(remoteSyllabus, curriculumBase)),
              ...(xp
                ? {
                    totalXp: xp.totalXp,
                    unlockedBadges: xp.unlockedBadges,
                  }
                : {}),
            }
          })
          if (userId) {
            const prev = readStudentHomeCache(userId)
            if (prev) {
              writeStudentHomeCache({
                ...prev,
                broadcasts,
                calendarEvents,
                totalXp: xp?.totalXp ?? prev.totalXp,
                unlockedBadges: xp?.unlockedBadges ?? prev.unlockedBadges,
              })
            }
          }
        })
      },

      toggleSyllabusSubtopic: (chapterId, subtopicId) => {
        const prev = get().curriculum
        set((s) => ({
          curriculum: s.curriculum.map((ch) => {
            if (ch.id !== chapterId) return ch
            return {
              ...ch,
              subtopics: ch.subtopics.map((st) => {
                if (st.id !== subtopicId) return st
                const done = !st.done
                return {
                  ...st,
                  done,
                  completedAt: done ? new Date().toISOString().slice(0, 10) : undefined,
                }
              }),
            }
          }),
        }))
        void saveSyllabusState(get().curriculum).then((result) => {
          if (!result.ok) {
            set({ curriculum: prev })
            get().triggerToast(friendlyError(result.error ?? 'Could not save syllabus.'))
            return
          }
          const chapter = get().curriculum.find((c) => c.id === chapterId)
          const sub = chapter?.subtopics.find((st) => st.id === subtopicId)
          if (sub?.done) {
            get().triggerToast(`Marked done · ${sub.title}`)
            get().pushNotification({
              role: 'student',
              title: 'Syllabus update',
              body: `${chapter?.subject}: “${sub.title}” marked complete.`,
            })
          }
        })
      },

      uploadSyllabusNote: async (chapterId, subtopicId, file) => {
        if (file.size > 2_500_000) {
          get().triggerToast('Note too large — keep under 2.5 MB.')
          return
        }

        let noteDataUrl = ''
        let storedRemotely = false
        const upload = await uploadSyllabusNoteFile(chapterId, subtopicId, file)
        if (upload.ok) {
          noteDataUrl = upload.publicUrl
          storedRemotely = true
        } else {
          noteDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result ?? ''))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
          })
          get().triggerToast(upload.error || 'Stored note on this device only')
        }

        // Remove previous remote file if replacing
        const prev = get()
          .curriculum.find((c) => c.id === chapterId)
          ?.subtopics.find((st) => st.id === subtopicId)?.noteDataUrl
        if (storedRemotely && prev && prev !== noteDataUrl) {
          void deleteSyllabusNoteFile(prev)
        }

        set((s) => ({
          curriculum: s.curriculum.map((ch) => {
            if (ch.id !== chapterId) return ch
            return {
              ...ch,
              subtopics: ch.subtopics.map((st) =>
                st.id === subtopicId
                  ? {
                      ...st,
                      noteName: file.name,
                      noteDataUrl,
                      noteMime: file.type || 'application/octet-stream',
                      noteUploadedAt: new Date().toISOString().slice(0, 10),
                    }
                  : st,
              ),
            }
          }),
        }))
        void saveSyllabusState(get().curriculum)
        get().triggerToast(
          storedRemotely ? `Notes uploaded · ${file.name}` : `Notes saved locally · ${file.name}`,
        )
        const chapter = get().curriculum.find((c) => c.id === chapterId)
        const sub = chapter?.subtopics.find((st) => st.id === subtopicId)
        get().pushNotification({
          role: 'student',
          title: 'Teacher notes ready',
          body: `${chapter?.subject} · ${sub?.title}: new notes from your teacher.`,
        })
      },

      clearSyllabusNote: (chapterId, subtopicId) => {
        const prev = get()
          .curriculum.find((c) => c.id === chapterId)
          ?.subtopics.find((st) => st.id === subtopicId)?.noteDataUrl
        void deleteSyllabusNoteFile(prev)
        set((s) => ({
          curriculum: s.curriculum.map((ch) => {
            if (ch.id !== chapterId) return ch
            return {
              ...ch,
              subtopics: ch.subtopics.map((st) =>
                st.id === subtopicId
                  ? {
                      ...st,
                      noteName: undefined,
                      noteDataUrl: undefined,
                      noteMime: undefined,
                      noteUploadedAt: undefined,
                    }
                  : st,
              ),
            }
          }),
        }))
        void saveSyllabusState(get().curriculum)
        get().triggerToast('Notes removed.')
      },

      updateSyllabusLinks: (chapterId, subtopicId, links) => {
        const prev = get().curriculum
        set((s) => ({
          curriculum: s.curriculum.map((ch) => {
            if (ch.id !== chapterId) return ch
            return {
              ...ch,
              subtopics: ch.subtopics.map((st) => {
                if (st.id !== subtopicId) return st
                return {
                  ...st,
                  youtubeUrl: links.youtubeUrl?.trim() || undefined,
                  revisionNotesUrl: links.revisionNotesUrl?.trim() || st.revisionNotesUrl,
                  revisionNotesName: links.revisionNotesUrl?.trim()
                    ? st.revisionNotesName || `${st.title}-revision`
                    : st.revisionNotesName,
                }
              }),
            }
          }),
        }))
        void saveSyllabusState(get().curriculum).then((result) => {
          if (!result.ok) {
            set({ curriculum: prev })
            get().triggerToast(friendlyError(result.error ?? 'Could not save links.'))
            return
          }
          get().triggerToast('Topic links saved.')
        })
      },

      scheduleInterview: (id) => {
        const prev = get().candidates.find((c) => c.id === id)?.status
        set((s) => ({
          candidates: s.candidates.map((c) => (c.id === id ? { ...c, status: 'Interview Scheduled' } : c)),
        }))
        const c = get().candidates.find((x) => x.id === id)
        if (typeof id === 'string' && id.includes('-')) {
          void scheduleHiringInterview(id).then((result) => {
            if (!result.ok) {
              if (prev) {
                set((s) => ({
                  candidates: s.candidates.map((row) => (row.id === id ? { ...row, status: prev } : row)),
                }))
              }
              get().triggerToast(result.error ?? 'Could not schedule interview.')
              return
            }
            get().triggerToast(`Interview scheduled with ${c?.name ?? 'candidate'}.`)
          })
          return
        }
        get().triggerToast(`Interview scheduled with ${c?.name ?? 'candidate'}.`)
      },

      tickBus: () => {
        const wasAtSchool = get().busReachedSchool
        set((s) => {
          const next = s.busPosition + 1.2
          const wrapped = next >= 96 ? 12 : next
          const busReachedSchool = wrapped >= 88
          const fleet = s.fleet.map((b) =>
            b.active ? { ...b, position: b.id === 'bus_14' ? wrapped : (b.position + 0.8) % 95 } : b,
          )
          return { busPosition: wrapped, busReachedSchool, fleet }
        })
        if (!wasAtSchool && get().busReachedSchool) {
          get().pushNotification({
            role: 'parent',
            title: 'Bus arrived at school',
            body: `Bus 14 reached campus. ${childFirstName(get().linkedStudent)} is safe at school.`,
          })
        }
      },

      resetDemoData: () => {
        set({
          attendanceRecords: initialAttendance,
          tasks: initialTasks,
          studentGrades: initialGrades,
          roster: initialRoster,
          unlockedBadges: [],
          totalXp: 0,
          fees: initialFees,
          feesHasMore: false,
          paymentHistory: initialPaymentHistory,
          outstandingFees: 42500,
          paymentReceipt: null,
          paymentProcessing: false,
          paymentMethod: 'upi',
          upiId: '',
          paymentSubmissions: [],
          schoolPaymentSettings: {
            upiId: 'sunrise.school@oksbi',
            accountName: 'Sunrise Public School',
            bankName: 'Demo Bank',
            ifsc: '',
            instructions:
              'Pay the exact outstanding amount via UPI, then submit the UTR here. ₹0 gateway fee.',
          },
          broadcasts: initialBroadcasts,
          calendarEvents: initialCalendar,
          leaves: initialLeaves,
          curriculum: withSyllabusLearningLinks(initialCurriculum),
          timetableByDay: getLocalTimetable(),
          teachers: schoolTeachers,
          candidates: initialCandidates,
          fleet: initialFleet,
          notifications: initialNotifications,
          showingSampleData: true,
          busPosition: 40,
          busReachedSchool: false,
          studyScore: computeStudyScore(attendancePercent(initialAttendance), homeworkPercent(initialTasks)),
          aiResponse: '',
          quizMode: false,
          activeQuiz: null,
          quizScore: null,
          gkProgress: emptyGkProgress(),
          confidentialDocs: [],
          scanStep: 'select',
          scanInsight: null,
          scanPreviewUrl: null,
          scanError: null,
          remediationMarkdown: '',
          validationSubmitted: false,
          selectedValidationAnswer: null,
          learningRoadmap: null,
        })
        get().triggerToast('Demo data reset to starting state.')
      },

      setAiPrompt: (aiPrompt) => set({ aiPrompt }),
      setAiLoading: (aiLoading) => set({ aiLoading }),
      setAiResult: (aiResponse, aiSource) => set({ aiResponse, aiSource, aiLoading: false, quizMode: false }),
      setQuiz: (activeQuiz, aiSource) =>
        set({
          activeQuiz,
          quizMode: !!activeQuiz,
          selectedAnswers: {},
          quizScore: null,
          aiLoading: false,
          aiResponse: '',
          aiSource: aiSource ?? null,
        }),
      setSelectedAnswer: (qIdx, optIdx) =>
        set((s) => ({ selectedAnswers: { ...s.selectedAnswers, [qIdx]: optIdx } })),
      submitQuiz: () => {
        const { activeQuiz, selectedAnswers } = get()
        if (!activeQuiz) return
        let correct = 0
        activeQuiz.questions.forEach((q, idx) => {
          if (selectedAnswers[idx] === q.answerIndex) correct += 1
        })
        set({ quizScore: correct })
        if (correct === activeQuiz.questions.length) {
          void awardXpEvent(get, 'quiz_perfect', 'quiz')
          get().triggerToast('Perfect quiz! +100 XP · Quiz Whiz unlocked.')
        }
      },
      setListening: (isListening) => set({ isListening }),
      setSpeaking: (isSpeaking) => set({ isSpeaking }),
      clearAiPanel: () =>
        set({ aiResponse: '', quizMode: false, activeQuiz: null, quizScore: null, aiSource: null }),

      startScan: (target) => {
        const insight = getDemoInsight(target)
        set({
          scanTarget: target,
          scanStep: 'scanning',
          selectedValidationAnswer: null,
          validationSubmitted: false,
          remediationMarkdown: '',
          scanInsight: null,
          scanPreviewUrl: null,
          scanError: null,
          learningRoadmap: null,
        })
        window.setTimeout(() => {
          set({
            scanStep: 'evaluated',
            scanInsight: insight,
            scanConfidence: insight.confidence,
            scanModel: insight.model || 'Offline coach',
            learningRoadmap: roadmapFromInsight(insight),
          })
        }, 900)
      },

      evaluatePaperScan: async (target, file) => {
        const previousPreview = get().scanPreviewUrl
        if (previousPreview) URL.revokeObjectURL(previousPreview)

        set({
          scanTarget: target,
          scanStep: 'scanning',
          selectedValidationAnswer: null,
          validationSubmitted: false,
          remediationMarkdown: '',
          remediationSource: null,
          scanInsight: null,
          scanError: null,
          scanPreviewUrl: null,
          learningRoadmap: null,
        })

        try {
          const payload = await fileToVisionPayload(file)
          set({ scanPreviewUrl: payload.previewUrl })
          const insight = await evaluatePaperCoach(target, payload.base64, payload.mimeType)
          set({
            scanStep: 'evaluated',
            scanInsight: insight,
            scanConfidence: insight.confidence,
            scanModel: insight.model || (insight.source === 'live' ? 'Gemini vision' : 'Offline coach'),
            scanError:
              insight.source === 'offline'
                ? insight.error
                  ? `Live vision unavailable — ${insight.error}`
                  : 'Live vision unavailable — showing coach fallback.'
                : null,
            learningRoadmap: roadmapFromInsight(insight),
          })
          get().triggerToast(
            insight.source === 'live'
              ? 'Paper evaluated — 14-day roadmap ready.'
              : 'Offline coach — pilot roadmap from science template.',
          )
        } catch (err) {
          const insight = getDemoInsight(target)
          set({
            scanStep: 'evaluated',
            scanInsight: insight,
            scanConfidence: insight.confidence,
            scanModel: insight.model || 'Offline coach',
            scanError: err instanceof Error ? err.message : 'Could not read that photo.',
            learningRoadmap: roadmapFromInsight(insight),
          })
          get().triggerToast('Could not process photo — showing fallback coach + roadmap.')
        }
      },

      finishScanEvaluation: () => {
        const insight = get().scanInsight ?? getDemoInsight(get().scanTarget)
        set({
          scanStep: 'evaluated',
          scanInsight: insight,
          scanConfidence: insight.confidence,
          scanModel: insight.model || 'Coach',
          learningRoadmap: get().learningRoadmap ?? roadmapFromInsight(insight),
        })
      },

      setRemediation: (remediationMarkdown, remediationSource) =>
        set({ remediationMarkdown, remediationSource, remediationLoading: false, scanStep: 'analogy' }),
      setRemediationLoading: (remediationLoading) => set({ remediationLoading, scanStep: 'analogy' }),
      setScanStep: (scanStep) => set({ scanStep }),
      setValidationAnswer: (selectedValidationAnswer) => set({ selectedValidationAnswer }),

      submitValidation: () => {
        const { scanTarget, selectedValidationAnswer, scanInsight } = get()
        const insight = scanInsight ?? getDemoInsight(scanTarget)
        if (selectedValidationAnswer === null) return
        set({ validationSubmitted: true })
        if (selectedValidationAnswer !== insight.checkAnswerIndex) {
          get().triggerToast('Not quite — review the analogy and try again.')
          set({ validationSubmitted: false })
          return
        }
        // Practice only — never write official report-card grades from AI
        set({ scanStep: 'validated' })
        void awardXpEvent(get, 'scan_practice_pass', 'scan')
        void awardXpEvent(get, 'scan_practice_scholar', 'scan-badge')
        get().pushNotification({
          role: 'student',
          title: 'Concept practiced',
          body: `${insight.flaggedWeakness} (practice — not an official mark)`,
        })
        get().pushNotification({
          role: 'parent',
          title: 'Paper coach practice',
          body: `${childFirstName(get().linkedStudent)} practiced ${insight.subject}. Official marks stay with the teacher.`,
        })
        get().triggerToast('Practice check passed · XP earned (report card unchanged).')
        void scanTarget
      },

      resetScanner: () => {
        const preview = get().scanPreviewUrl
        if (preview) URL.revokeObjectURL(preview)
        set({
          scanStep: 'select',
          validationSubmitted: false,
          selectedValidationAnswer: null,
          remediationMarkdown: '',
          remediationSource: null,
          scanInsight: null,
          scanPreviewUrl: null,
          scanError: null,
          learningRoadmap: null,
        })
      },

      completeRoadmapItem: (itemId) => {
        const current = get().learningRoadmap
        if (!current) return
        const next = markRoadmapItemDone(current, itemId)
        set({ learningRoadmap: next })
        const item = next.items.find((i) => i.id === itemId)
        if (item?.status === 'done') {
          get().triggerToast(`Roadmap: “${item.title}” marked done`)
        }
      },

      setGanttDay: (selectedGanttDay) => set({ selectedGanttDay }),

      saveTimetable: async (className, week) => {
        const result = await saveTimetableWeek(className, week)
        if (!result.ok) {
          get().triggerToast(result.error ?? 'Could not save timetable.')
          return false
        }
        const refreshed = await fetchTimetableByDay(className)
        set({ timetableByDay: refreshed })
        get().pushNotification({
          role: 'student',
          title: 'Timetable updated',
          body: `${className} schedule was updated by school.`,
        })
        get().pushNotification({
          role: 'teacher',
          title: 'Timetable updated',
          body: `${className} periods were saved by school admin.`,
        })
        get().triggerToast('Timetable saved for class.')
        return true
      },

      setLifecycleSubject: (selectedLifecycleSubject) => set({ selectedLifecycleSubject }),
      setLifecycleMetric: (selectedLifecycleMetric) => set({ selectedLifecycleMetric }),

      setGamificationProjection: (totalXp, unlockedBadges) => set({ totalXp, unlockedBadges }),

      updateStudentProfile: (profile) =>
        set((s) => ({
          studentProfile: { ...s.studentProfile, ...profile },
        })),

      registerForCompetition: (competitionId) =>
        set((s) => {
          const exists = s.competitionEnrollments.some((e) => e.competitionId === competitionId)
          if (exists) return s
          const newEnrollment: CompetitionEnrollment = {
            competitionId,
            status: 'registered',
            registeredAt: new Date().toISOString().slice(0, 10),
          }
          return {
            competitionEnrollments: [...s.competitionEnrollments, newEnrollment],
          }
        }),

      payForCompetition: (competitionId) =>
        set((s) => {
          const enrollments = s.competitionEnrollments.map((e) => {
            if (e.competitionId !== competitionId) return e
            return {
              ...e,
              status: 'paid' as const,
              paidAt: new Date().toISOString().slice(0, 10),
            }
          })
          return { competitionEnrollments: enrollments }
        }),

      completeCompetition: (competitionId, rank) =>
        set((s) => {
          const comp = s.competitions.find((c) => c.id === competitionId)
          if (!comp) return s
          const enrollments = s.competitionEnrollments.map((e) => {
            if (e.competitionId !== competitionId) return e
            return {
              ...e,
              status: 'result' as const,
              participatedAt: new Date().toISOString().slice(0, 10),
              rank,
              totalParticipants: comp.participantCount,
              resultPostedAt: new Date().toISOString().slice(0, 10),
            }
          })
          const newProfileComp = {
            id: `comp_profile_${competitionId}`,
            title: comp.title,
            subtitle: comp.city,
            date: comp.date,
            meta: `Rank ${rank} / ${comp.participantCount}`,
            sourceCompetitionId: competitionId,
          }
          const updatedProfile = {
            ...s.studentProfile,
            competitions: [
              ...s.studentProfile.competitions.filter((c) => c.sourceCompetitionId !== competitionId),
              newProfileComp,
            ],
          }
          return {
            competitionEnrollments: enrollments,
            studentProfile: updatedProfile,
          }
        }),

      recordGkRound: (level, score, total, passed) => {
        set((s) => {
          const prev = s.gkProgress[level]
          return {
            gkProgress: {
              ...s.gkProgress,
              [level]: {
                bestScore: Math.max(prev.bestScore, score),
                bestTotal: total,
                attempts: prev.attempts + 1,
                passed: prev.passed || passed,
                lastPlayedAt: new Date().toISOString(),
              },
              roundsCompleted: s.gkProgress.roundsCompleted + 1,
            },
          }
        })
        const xpHint = passed ? 40 + Math.round((score / Math.max(total, 1)) * 40) : 15
        const eventType = !passed
          ? 'gk_attempt'
          : level === 'hard'
            ? 'gk_pass_hard'
            : level === 'medium'
              ? 'gk_pass_medium'
              : 'gk_pass_easy'
        void awardXpEvent(get, eventType, `gk-${level}`)
        get().triggerToast(`GK ${level}: ${score}/${total} · +${xpHint} XP`)
      },

      loadConfidentialDocs: async () => {
        const docs = await listConfidentialDocs()
        set({ confidentialDocs: docs })
      },

      addConfidentialDoc: async (file, title, category) => {
        const result = await uploadConfidentialDoc({ file, title, category })
        if (!result.ok) {
          get().triggerToast(result.error)
          return false
        }
        set((s) => ({
          confidentialDocs: [result.doc, ...s.confidentialDocs.filter((d) => d.id !== result.doc.id)],
        }))
        get().triggerToast(
          result.doc.storage === 'cloud'
            ? 'Document stored in your private vault.'
            : 'Document saved in this device’s private vault.',
        )
        return true
      },

      removeConfidentialDoc: async (id) => {
        const doc = get().confidentialDocs.find((d) => d.id === id)
        if (!doc) return false
        const result = await deleteConfidentialDoc(doc)
        if (!result.ok) {
          get().triggerToast(result.error || 'Could not delete document.')
          return false
        }
        set((s) => ({ confidentialDocs: s.confidentialDocs.filter((d) => d.id !== id) }))
        get().triggerToast('Document removed from vault.')
        return true
      },

      startTask: (id) =>
        set((s) => ({
          tasks: s.tasks.map((t) => (t.id === id ? { ...t, started: true } : t)),
        })),
    }),
    {
      name: 'orbit-school-v2',
      version: 3,
      migrate: (persisted: unknown) => {
        const state = (persisted || {}) as {
          studentProfile?: { name?: string; grade?: string; school?: string }
        }
        const profile = state.studentProfile
        // Drop stale offline Class 11-A demo grade so cloud roster can own identity.
        if (profile?.grade === 'Class 11-A') {
          return {
            ...state,
            studentProfile: {
              ...profile,
              name: '',
              grade: '',
              school: profile.school === 'Sunrise Public School' ? '' : profile.school,
            },
          }
        }
        return state
      },
      // Persist UI/prefs + last display name/grade so Home isn't blank before hydrate.
      partialize: (s) => ({
        lang: s.lang,
        theme: s.theme,
        largerText: s.largerText,
        reduceMotion: s.reduceMotion,
        privacyProfile: s.privacyProfile,
        studentProfile: {
          ...initialStudentProfile,
          name: s.studentProfile.name,
          grade: s.studentProfile.grade,
          interests: s.studentProfile.interests,
          statement: s.studentProfile.statement,
        },
        teacherClasses: s.teacherClasses,
        teacherActiveClass: s.teacherActiveClass,
        teacherAcademicProfile: s.teacherAcademicProfile,
      }),
    },
  ),
)
