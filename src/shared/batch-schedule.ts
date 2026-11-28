import { applies, periodBlock, place } from './model'
import type { Course, Data, Entry, Section, Term } from './model'
import { freeRooms, roomChoices } from './room-choices'
import { eligibleSlots, fixed } from './solver'
import { validate } from './validator'

export type BatchMode = 'unplaced' | 'rooms' | 'rebuild'
export interface BatchResult {
  entries: Entry[]
  failures: { sectionId: string; reason: string }[]
  timedOut: boolean
}
type Task = { section: Section; course: Course; entry: Entry; slots: ReturnType<typeof eligibleSlots>['slots']; noSlot: string; teachers: number }
type Cluster = Task[]
const timeoutText = '制限時間内に空き枠を見つけられませんでした。'
const related = (a: Section, b: Section) => !!a.sync && a.sync === b.sync || a.pairId === b.id || b.pairId === a.id

function allocateRooms(data: Data, term: Term, courses: Map<string, Course>, outOfTime: () => boolean) {
  const failures: BatchResult['failures'] = []
  const entries = data.entries.filter(e => e.term === term && !fixed(data, e))
  entries.forEach(e => { e.roomIds = [] })
  const demand = (entry: Entry) => courses.get(entry.sectionId)?.roomCount ?? 1
  const options = (entry: Entry, limit = 8) => {
    const course = courses.get(entry.sectionId)
    return course ? roomChoices(freeRooms(data, entry), course, limit) : []
  }
  const scarcity = new Map(entries.map(e => [e.id, freeRooms(data, e).length - demand(e)]))
  entries.sort((a, b) => scarcity.get(a.id)! - scarcity.get(b.id)! || demand(b) - demand(a) || b.length - a.length)
  const placed: Entry[] = []
  for (const entry of entries) {
    if (outOfTime()) break
    const free = options(entry, 1)[0]
    if (free) { entry.roomIds = free; placed.push(entry); continue }
    const periods = periodBlock(data.periods, entry.period, entry.length)
    const neighbors = placed.filter(e => e.day === entry.day &&
      periodBlock(data.periods, e.period, e.length).some(p => periods.includes(p))).slice(-8)
    function assign(entries: Entry[], index = 0): boolean {
      if (index === entries.length) return true
      if (outOfTime()) return false
      const current = entries[index]
      for (const ids of options(current)) {
        current.roomIds = ids
        if (assign(entries, index + 1)) return true
        current.roomIds = []
      }
      return false
    }
    const tryMove = (affected: Entry[]) => {
      const previous = affected.map(e => e.roomIds)
      affected.forEach(e => { e.roomIds = [] })
      if (assign([entry, ...affected])) return true
      affected.forEach((e, i) => { e.roomIds = previous[i] })
      return false
    }
    if (neighbors.some(e => tryMove([e])) || neighbors.some((e, i) => neighbors.slice(i + 1).some(other => tryMove([e, other])))) placed.push(entry)
  }
  for (const entry of entries) {
    if (entry.roomIds.length >= demand(entry)) continue
    failures.push({ sectionId: entry.sectionId, reason: outOfTime() ? timeoutText :
      `この曜日・時限に必要な教室 ${demand(entry)} 室を確保できませんでした。` })
  }
  return failures
}

export function autoSchedule(source: Data, term: Term, mode: BatchMode, resetRooms = false, timeLimit = 8500): BatchResult {
  const deadline = performance.now() + timeLimit
  const outOfTime = () => performance.now() >= deadline
  const existing = source.entries.filter(e => e.term === term)
  const courses = new Map(source.courses.map(c => [c.id, c]))
  const sectionCourses = new Map(source.sections.flatMap(s => {
    const c = courses.get(s.courseId)
    return c ? [[s.id, c] as const] : []
  }))
  const data = { ...source, entries: existing.filter(e => mode !== 'rebuild' || fixed(source, e)).map(e => ({ ...e, roomIds: [...e.roomIds] })) }
  if (mode === 'rooms') {
    const failures = allocateRooms(data, term, sectionCourses, outOfTime)
    return { entries: data.entries, failures, timedOut: outOfTime() }
  }
  if (mode === 'unplaced' && resetRooms) {
    // Keep a time budget for courses even if the original room assignments contain many conflicts.
    const roomDeadline = Math.min(deadline, performance.now() + 1800)
    allocateRooms(data, term, sectionCourses, () => performance.now() >= roomDeadline)
  }
  const previous = new Map(existing.map(e => [e.sectionId, e]))
  const anchored = new Set(data.entries.map(e => e.sectionId))
  const teacherCounts = new Map<string, number>()
  for (const a of source.assignments) teacherCounts.set(a.sectionId, (teacherCounts.get(a.sectionId) ?? 0) + 1)
  const tasks: Task[] = source.sections.flatMap(section => {
    const course = sectionCourses.get(section.id)
    if (!course || !applies(course, term) || course.inactive || section.inactive || section.locked || anchored.has(section.id)) return []
    const found = eligibleSlots(data, term, section.id, course)
    return [{ section, course, entry: previous.get(section.id) ?? place(section.id, term, 'mon', 1, course.length),
      slots: found.slots, noSlot: found.reason, teachers: teacherCounts.get(section.id) ?? 0 }]
  })
  const required = (c: Course) => c.required && c.grade != null && Number.isInteger(c.grade) && c.grade >= 1 && c.grade <= 4
  const taskOrder = (a: Task, b: Task) => Number(required(b.course)) - Number(required(a.course)) ||
    (required(a.course) ? b.course.length - a.course.length : 0) ||
    a.course.phase - b.course.phase || b.course.roomCount - a.course.roomCount ||
    Number(!!(b.section.sync || b.section.pairId)) - Number(!!(a.section.sync || a.section.pairId)) ||
    b.teachers - a.teachers || b.course.length - a.course.length || a.slots.length - b.slots.length
  const clusters: Cluster[] = []
  const remaining = new Set(tasks.sort(taskOrder))
  for (const start of remaining) {
    const group = [start]
    remaining.delete(start)
    for (const task of group) for (const candidate of remaining) if (related(task.section, candidate.section)) {
      group.push(candidate); remaining.delete(candidate)
    }
    clusters.push(group.sort(taskOrder))
  }
  const ordering = new Map(source.periods.map((period, index) => [period.id, index]))
  const sections = new Map(source.sections.map(s => [s.id, s]))
  const reasons = new Map<string, string>()
  const placed: Cluster[] = []

  function attempt(cluster: Cluster): boolean {
    const started = data.entries.length
    let inspected = 0
    function backtrack(index: number): boolean {
      if (outOfTime() || inspected >= 240) return false
      if (index === cluster.length) {
        const added = data.entries.slice(started)
        const issue = validate(data, term, true).find(i => added.some(e => i.entries.includes(e.id)))
        if (issue) { cluster.forEach(t => reasons.set(t.section.id, issue.text)); return false }
        return true
      }
      const { section, course, slots, noSlot, entry: old } = cluster[index]
      const references = data.entries.filter(e => {
        const other = sections.get(e.sectionId)
        return !!other && related(section, other)
      })
      if (!slots.length) { reasons.set(section.id, noSlot); return false }
      const time = slots.filter(slot => references.every(e => {
        if (e.day !== slot.day) return false
        return section.sync && section.sync === sections.get(e.sectionId)?.sync ? slot.period === e.period :
          Math.abs(ordering.get(slot.period)! - ordering.get(e.period)!) <= 1
      }))
      if (!time.length) { reasons.set(section.id, '同時開講・表裏ペアと出講条件を両立できる時限がありません。'); return false }
      const density = new Map<string, number>()
      for (const e of data.entries) {
        const key = e.day + e.period
        density.set(key, (density.get(key) ?? 0) + 1)
      }
      time.sort((a, b) => a.penalty - b.penalty || (density.get(a.day + a.period) ?? 0) - (density.get(b.day + b.period) ?? 0))
      let hasRoom = false
      for (const { day, period } of time) {
        if (outOfTime() || inspected >= 240) break
        const entry = { ...old, length: course.length, day, period, roomIds: [] as string[] }
        const rooms = roomChoices(freeRooms(data, entry), course, cluster.length === 1 ? 1 : 8)
        if (!rooms.length) continue
        hasRoom = true
        // Room overlap is handled before validation. Validate the other constraints once per slot.
        inspected++
        data.entries.push(entry)
        const issue = validate(data, term, true).find(i => i.entries.includes(entry.id) && i.code !== 'sync' && i.code !== 'pair')
        if (!issue) {
          for (const ids of rooms) {
            entry.roomIds = ids
            if (backtrack(index + 1)) return true
          }
        } else reasons.set(section.id, issue.text)
        data.entries.pop()
      }
      if (!hasRoom) reasons.set(section.id, `条件を満たす時限に必要な教室 ${course.roomCount} 室を確保できませんでした。`)
      return false
    }
    return backtrack(0)
  }

  const pending: Cluster[] = []
  for (const cluster of clusters) {
    if (!outOfTime() && attempt(cluster)) placed.push(cluster)
    else pending.push(cluster)
  }
  // Try moving a small group of nearby placements, leaving locked and pre-existing times intact.
  for (const cluster of pending) {
    if (outOfTime()) break
    const alternatives = placed.slice(-12)
    for (const displaced of alternatives) {
      if (outOfTime()) break
      const original = data.entries
      const displacedIds = new Set(displaced.map(t => t.section.id))
      data.entries = original.filter(e => !displacedIds.has(e.sectionId))
      if (attempt(cluster) && attempt(displaced)) { placed.push(cluster); break }
      data.entries = original
    }
  }
  const assigned = new Set(data.entries.map(e => e.sectionId))
  const failures = tasks.filter(t => !assigned.has(t.section.id)).map(t => ({
    sectionId: t.section.id, reason: outOfTime() ? timeoutText :
      reasons.get(t.section.id) ?? '同時開講・表裏ペアの科目と一緒に配置できませんでした。',
  }))
  if (resetRooms && mode === 'unplaced') {
    for (const entry of data.entries) {
      const required = sectionCourses.get(entry.sectionId)?.roomCount ?? 1
      if (anchored.has(entry.sectionId) && !fixed(data, entry) && entry.roomIds.length < required) failures.push({
        sectionId: entry.sectionId, reason: `配置済みの曜日・時限で教室 ${required} 室を確保できませんでした。`,
      })
    }
  }
  return { entries: data.entries, failures, timedOut: outOfTime() }
}
