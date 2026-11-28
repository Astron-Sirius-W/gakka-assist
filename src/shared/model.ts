export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export const TERMS = ['spring', 'fall'] as const
export const DAY_NAMES = ['月', '火', '水', '木', '金', '土', '日']
export const TERM_NAMES = { spring: '前期', fall: '後期', full_year: '通年' }
export const CATEGORIES = ['演習(2コマ)', '演習(1コマ)', 'セミナー', '専門講義', '般教', '英語', '児童', '学芸']
export const PHASES = [
  'セミナー候補・基礎演習', '児童・学芸員・英語必修', 'デザイン演習・応用演習',
  '情報リテラシー・DS概論', '1コマ演習・表裏ペア', 'セミナー・非常勤・その他',
]
export const MILESTONES = ['研究室計画書', '研究室要旨', '研究室パネル1', '研究室要旨2', '研究室パネル2', '最終発表内容']

export type Day = typeof DAYS[number]
export type Term = typeof TERMS[number]
export type Role = '●' | '◎' | '○'
export type Availability = 'ok' | 'prefer_off' | 'ng' | 'committee'
export type TimeBand = 'morning' | 'afternoon' | 'custom'
export interface TimeBandRule {
  id: string; term: Term | 'both'; grade: number | null; length: number | null; category: string
  band: TimeBand; periods: number[]; severity: 'warning' | 'error'; enabled: boolean
}
export interface Slot { day: Day; period: number }
export interface Period { id: number; label: string; start: string; end: string; teaching: boolean }
export const PERIODS: Period[] = [
  { id: 1, label: '1限', start: '09:00', end: '10:30', teaching: true },
  { id: 2, label: '2限', start: '10:40', end: '12:10', teaching: true },
  { id: 0, label: '昼休み', start: '12:10', end: '13:00', teaching: false },
  { id: 3, label: '3限', start: '13:00', end: '14:30', teaching: true },
  { id: 4, label: '4限', start: '14:40', end: '16:10', teaching: true },
  { id: 5, label: '5限', start: '16:20', end: '17:50', teaching: true },
  { id: 6, label: '6限', start: '18:00', end: '19:30', teaching: true },
  { id: 7, label: '放課後', start: '19:30', end: '20:00', teaching: false },
]
export interface Year { id: string; label: string; sandbox: boolean; archived: boolean }
export const canDeleteYear = (year: Year, years: Year[]) =>
  year.sandbox || years.some(other => !other.sandbox && other.id !== year.id)
export interface Teacher {
  id: string; code: string; name: string; furigana: string; role: string; fullTime: boolean
  quota: number; enforceSpan: boolean; maxPeriod: number | null
  maxExceptions: Partial<Record<Day, number | null>>; offDays: Day[]; notes: string
}
export interface TeacherSlot extends Slot {
  id: string; teacherId: string; term: Term; status: Availability; label: string
}
export interface Room {
  id: string; code: string; name: string; floor: number; capacity: number; projector: boolean
  blackout: boolean; pc: boolean; wifi: 'strong' | 'normal' | 'weak'; adjacent: string[]; notes: string
}
export interface Course {
  id: string; term: Term | 'full_year'; name: string; category: string; grade: number | null
  length: number; teacherCount: number; roomCount: number; required: boolean; inactive: boolean
  phase: number; blackout: boolean; pc: boolean; weakWifi: boolean; preferredRooms: string[]; tags: string[]; roomNotes?: string
  preferredBand?: Exclude<TimeBand, 'custom'> | 'any'
}
export interface Section { id: string; courseId: string; suffix: string; sync: string; pairId: string; locked: boolean; teacherCount?: number; inactive?: boolean }
export interface Assignment { id: string; sectionId: string; teacherId: string; role: Role }
export interface Entry extends Slot { id: string; term: Term; sectionId: string; length: number; roomIds: string[]; locked: boolean }
export interface Group { id: string; name: string; teacherId: string; photoDir: string }
export interface Student {
  id: string; groupId: string; number: string; name: string; furigana: string; grade: string
  tags: string[]; photoFilename: string; photoPath?: string; preferred: Slot[]; length: number; archived: boolean
  meetingInterval?: 1 | 2 | 3 | 4; meetingStartWeek?: 1 | 2 | 3 | 4
}
export interface AttendanceRoster { id: string; name: string; courseId?: string; photoDir: string; notes: string }
export interface RosterStudent {
  id: string; rosterId: string; number: string; name: string; furigana: string; grade: string
  photoFilename: string; photoPath?: string; memo: string; tags?: string[]
}
export type RosterTarget = { kind: 'zemi' | 'roster'; id: string }
export const GRADES = ['', '1', '2', '3', '4', 'M1', 'M2', 'D'] as const
export type Grade = typeof GRADES[number]
export function normalizeGrade(raw: string): Grade {
  const value = raw.normalize('NFKC').replace(/\s+/gu, '').toUpperCase()
  const undergraduate = /^B?([1-4])(?:年(?:生)?)?$/u.exec(value)?.[1]
  const masters = /^(?:M|修士)([12])(?:年(?:生)?)?$/u.exec(value)?.[1]
  return undergraduate as Grade || (masters ? ('M' + masters) as Grade : /^(?:D[1-3]?|博士)$/u.test(value) ? 'D' : '')
}
export function gradeLabel(raw: string) {
  const grade = normalizeGrade(raw)
  return /^[1-4]$/u.test(grade) ? grade + '年' : grade || '—'
}
export const gradeOptions: [string, string][] = GRADES.map(grade => [grade, grade ? gradeLabel(grade) : '未設定'])
export interface DayOverride { id: string; groupId: string; date: string; holiday: boolean; remark: string }
export interface ZemiEntry {
  id: string; groupId: string; date: string; period: number; length: number
  type: 'student' | 'admin' | 'custom'; studentIds: string[]; label: string
}
export interface Milestone { id: string; groupId: string; order: number; label: string; due: string }
export interface StudentFile {
  id: string; studentId: string; milestoneId: string; name: string; path: string
  status: 'pending' | 'submitted' | 'reviewed'; memo: string; updated: string
}
export interface Meeting extends Slot {
  id: string; term: Term; title: string; date: string; length: number
  roomId: string; required: string[]; optional: string[]
}

export interface Data {
  periods: Period[]; spanMinutes: number
  teachers: Teacher[]; availability: TeacherSlot[]; rooms: Room[]; courses: Course[]; sections: Section[]
  assignments: Assignment[]; entries: Entry[]; groups: Group[]; students: Student[]; overrides: DayOverride[]
  zemi: ZemiEntry[]; milestones: Milestone[]; files: StudentFile[]; meetings: Meeting[]; timeBandRules: TimeBandRule[]
  attendanceRosters: AttendanceRoster[]; rosterStudents: RosterStudent[]
}
export type Table = { [K in keyof Data]: Data[K] extends { id: string }[] ? K : never }[keyof Data]
export const TABLES = {
  teachers: 'teachers', availability: 'teacher_availability', rooms: 'rooms', courses: 'courses',
  sections: 'course_sections', assignments: 'course_assignments', entries: 'timetable_entries',
  groups: 'zemi_groups', students: 'zemi_students', overrides: 'zemi_day_overrides',
  zemi: 'zemi_schedule_entries', milestones: 'zemi_milestones', files: 'zemi_student_files', meetings: 'meetings', timeBandRules: 'time_band_rules',
  attendanceRosters: 'attendance_rosters', rosterStudents: 'attendance_roster_students',
} as const satisfies Record<Exclude<Table, 'periods'>, string>
export type EntityTable = keyof typeof TABLES
export interface Workspace { year: Year; data: Data; revision: number }
export interface Snapshot { id: string; name: string; created: string }

export const id = () => crypto.randomUUID()
export const blank = (): Data => ({
  periods: structuredClone(PERIODS), spanMinutes: 450,
  teachers: [], availability: [], rooms: [], courses: [], sections: [], assignments: [], entries: [],
  groups: [], students: [], overrides: [], zemi: [], milestones: [], files: [], meetings: [], timeBandRules: [],
  attendanceRosters: [], rosterStudents: [],
})
export const newTeacher = (): Teacher => ({
  id: id(), code: '', name: '', furigana: '', role: '教授', fullTime: true, quota: 6, enforceSpan: true,
  maxPeriod: null, maxExceptions: {}, offDays: [], notes: '',
})
export const newRoom = (): Room => ({
  id: id(), code: '', name: '', floor: 0, capacity: 40,
  projector: true, blackout: false, pc: false, wifi: 'normal', adjacent: [], notes: '',
})
export const newCourse = (term: Term = 'spring'): Course => ({
  id: id(), term, name: '', category: CATEGORIES[0], grade: null, length: 1, teacherCount: 1,
  roomCount: 1, required: false, inactive: false, phase: 6, blackout: false, pc: false,
  weakWifi: false, preferredRooms: [], tags: [],
})
export const newSection = (courseId: string, suffix = ''): Section =>
  ({ id: id(), courseId, suffix, sync: '', pairId: '', locked: false })
export const newStudent = (groupId = ''): Student => ({
  id: id(), groupId, number: '', name: '', furigana: '', grade: '', tags: [],
  photoFilename: '', preferred: [], length: 1, archived: false,
})
export const newRosterStudent = (rosterId: string): RosterStudent =>
  ({ id: id(), rosterId, number: '', name: '', furigana: '', grade: '', photoFilename: '', memo: '', tags: [] })
export const zemiStudents = (d: Data, groupId: string) =>
  d.students.filter(s => s.groupId === groupId && !s.archived).sort(byStudentNumber)
const byStudentNumber = (a: { number: string }, b: { number: string }) => a.number.localeCompare(b.number, 'ja', { numeric: true })
export function rosterDetails(d: Data, target: RosterTarget) {
  if (target.kind === 'zemi') {
    const group = d.groups.find(g => g.id === target.id)
    return { name: group?.name ?? '', photoDir: group?.photoDir ?? '', students: zemiStudents(d, target.id) }
  }
  const roster = d.attendanceRosters.find(r => r.id === target.id)
  return { name: roster?.name ?? '', photoDir: roster?.photoDir ?? '',
    students: d.rosterStudents.filter(s => s.rosterId === target.id).sort(byStudentNumber) }
}
export function normalizeStudentGrades(d: Data) {
  for (const s of [...d.students, ...d.rosterStudents]) s.grade = normalizeGrade(s.grade)
  return d
}
export const place = (sectionId: string, term: Term, day: Day, period: number, length: number): Entry =>
  ({ id: id(), sectionId, term, day, period, length, roomIds: [], locked: false })
export const dayText = (day: Day) => DAY_NAMES[DAYS.indexOf(day)]
export const dateDay = (date: string): Day => DAYS[(new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7]
export const slotText = (e: Slot) => `${dayText(e.day)}曜 ${e.period}限`
export const applies = (c: Course, term: Term) => c.term === term || c.term === 'full_year'
export const sectionName = (data: Data, sectionId: string) => {
  const section = data.sections.find(s => s.id === sectionId)
  const course = data.courses.find(c => c.id === section?.courseId)
  return [course?.name, section?.suffix].filter(Boolean).join(' ') || '科目未設定'
}
export const teacherIds = (data: Data, sectionId: string) => data.assignments
  .filter(a => a.sectionId === sectionId).map(a => a.teacherId)
export const teacherText = (data: Data, sectionId: string) => teacherIds(data, sectionId)
  .map(t => data.teachers.find(teacher => teacher.id === t)?.name).filter(Boolean).join('・')
export const roomText = (data: Data, roomIds: string[]) => roomIds
  .map(r => data.rooms.find(room => room.id === r)?.code).filter(Boolean).join('・')
export const contains = (start: number, length: number, period: number) => period >= start && period < start + length
export const overlap = (a: number, al: number, b: number, bl: number) => a < b + bl && b < a + al
export const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m }
export function periodBlock(periods: Period[], start: number, length: number, teachingOnly = true) {
  const index = periods.findIndex(p => p.id === start)
  if (index < 0 || !Number.isInteger(length) || length < 1) return []
  const block = periods.slice(index, index + length)
  return block.length === length && (!teachingOnly || block.every(p => p.teaching)) ? block : []
}
export function removeCourse(d: Data, courseId: string) {
  const sectionIds = new Set(d.sections.filter(s => s.courseId === courseId).map(s => s.id))
  d.courses = d.courses.filter(c => c.id !== courseId)
  d.sections = d.sections.filter(s => !sectionIds.has(s.id))
  d.sections.forEach(s => { if (sectionIds.has(s.pairId)) s.pairId = '' })
  d.assignments = d.assignments.filter(a => !sectionIds.has(a.sectionId))
  d.entries = d.entries.filter(e => !sectionIds.has(e.sectionId))
  d.attendanceRosters.filter(r => r.courseId === courseId).forEach(r => { delete r.courseId })
}
export function inherit(source: Data): Data {
  const next = structuredClone(source)
  next.overrides = []; next.zemi = []; next.files = []
  next.rosterStudents = []
  next.meetings = next.meetings.filter(m => !m.date)
  const keys = Object.keys(TABLES) as EntityTable[]
  const ids = new Map(keys.flatMap(key => next[key].map(record => [record.id, id()] as const)))
  const remap = (value: string) => ids.get(value) ?? ''
  keys.forEach(key => next[key].forEach(record => { record.id = remap(record.id) }))
  next.availability.forEach(a => { a.teacherId = remap(a.teacherId) })
  next.rooms.forEach(r => { r.adjacent = r.adjacent.map(remap).filter(Boolean) })
  next.courses.forEach(c => { c.preferredRooms = c.preferredRooms.map(remap).filter(Boolean) })
  next.sections.forEach(s => { s.courseId = remap(s.courseId); s.pairId = remap(s.pairId); s.locked = false })
  next.assignments.forEach(a => { a.teacherId = remap(a.teacherId); a.sectionId = remap(a.sectionId) })
  next.entries.forEach(e => { e.sectionId = remap(e.sectionId); e.roomIds = e.roomIds.map(remap).filter(Boolean); e.locked = false })
  next.groups.forEach(g => { g.teacherId = remap(g.teacherId) })
  next.attendanceRosters.forEach(r => { r.courseId = r.courseId ? remap(r.courseId) || undefined : undefined })
  next.students = next.students.filter(s => !s.archived)
  next.students.forEach(s => {
    s.groupId = remap(s.groupId)
    s.grade = normalizeGrade(s.grade)
    s.archived = ['4', 'M2'].includes(s.grade)
    if (s.archived) s.groupId = ''
    else s.grade = ({ '1': '2', '2': '3', '3': '4', M1: 'M2' } as Record<string, string>)[s.grade] ?? s.grade
  })
  next.milestones.forEach(m => { m.groupId = remap(m.groupId) })
  next.meetings.forEach(m => {
    m.roomId = remap(m.roomId)
    m.required = m.required.map(remap).filter(Boolean)
    m.optional = m.optional.map(remap).filter(Boolean)
  })
  return next
}
