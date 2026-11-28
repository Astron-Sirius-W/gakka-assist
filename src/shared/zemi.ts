import { dateDay, id, periodBlock, sectionName, teacherIds } from './model'
import type { Data, Period, StudentFile, Term, ZemiEntry } from './model'

export function submissionStatus(files: Pick<StudentFile, 'status'>[]): StudentFile['status'] {
  if (files.some(f => f.status === 'reviewed')) return 'reviewed'
  return files.some(f => f.status === 'submitted') ? 'submitted' : 'pending'
}

export function termStart(year: string, term: Term) {
  const numeric = /^\d{4}$/.test(year) ? year : String(new Date().getFullYear())
  const date = term === 'spring' ? `${numeric}-04-01` : `${numeric}-10-01`
  const day = new Date(date + 'T12:00:00Z').getUTCDay()
  return shiftDate(date, (8 - day) % 7)
}
export function shiftDate(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function zemiClasses(data: Data, groupId: string, term: Term, date: string) {
  const g = data.groups.find(g => g.id === groupId)
  if (!g || data.overrides.some(o => o.groupId === groupId && o.date === date && o.holiday)) return []
  return data.entries.filter(e => e.term === term && e.day === dateDay(date) && teacherIds(data, e.sectionId).includes(g.teacherId))
    .map(e => ({ ...e, title: sectionName(data, e.sectionId) }))
}

export function zemiBlock(data: Data, entry: Pick<ZemiEntry, 'period' | 'length'>): Period[] {
  return periodBlock(data.periods, entry.period, entry.length, entry.length > 1)
}

export function planZemi(data: Data, groupId: string, term: Term, start: string, weeks = 15) {
  const planned: ZemiEntry[] = []
  const students = data.students.filter(s => s.groupId === groupId && !s.archived)
  let skipped = 0
  for (let week = 0; week < weeks; week++) for (const s of students) {
    const interval = s.meetingInterval ?? 1
    const elapsed = week - ((s.meetingStartWeek ?? 1) - 1)
    if (elapsed < 0 || elapsed % interval !== 0) continue
    const dates = Array.from({ length: 7 }, (_, offset) => shiftDate(start, week * 7 + offset))
    if (data.zemi.some(e => e.groupId === groupId && dates.includes(e.date) && e.studentIds.includes(s.id))) continue
    let added = false
    for (const preference of s.preferred) {
      const date = dates.find(d => dateDay(d) === preference.day)
      if (!date || data.overrides.some(o => o.groupId === groupId && o.date === date && o.holiday)) continue
      const candidate = { id: id(), groupId, date, period: preference.period, length: s.length, type: 'student' as const, studentIds: [s.id], label: '' }
      const block = zemiBlock(data, candidate)
      const existing = [...data.zemi, ...planned].filter(e => e.groupId === groupId && e.date === date)
      const busy = [...existing.flatMap(e => zemiBlock(data, e)), ...zemiClasses(data, groupId, term, date).flatMap(e =>
        periodBlock(data.periods, e.period, e.length))]
      if (!block.length || block.some(p => busy.some(b => b.id === p.id))) continue
      planned.push(candidate); added = true; break
    }
    if (!added) skipped++
  }
  return { planned, skipped }
}
