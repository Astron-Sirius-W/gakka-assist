import { DAYS, applies, dayText, periodBlock, place, sectionName, teacherIds } from './model'
import type { Course, Data, Entry, Term } from './model'
import { validate } from './validator'
import { applicableBands, bandTitle, outsideBand } from './time-bands'
import { freeRooms, roomChoices } from './room-choices'

export interface Move { before?: Entry; after: Entry }
export interface Candidate { moves: Move[]; warnings: number; gaps: number; preferences: number }
export interface SearchResult { status: 'ok' | 'impossible' | 'timeout' | 'exhausted'; candidates: Candidate[]; reasons: string[] }
export interface SearchRequest { data: Data; term: Term; sectionIds: string[]; issueKey?: string }
const same = (a: Entry, b: Entry) => a.day === b.day && a.period === b.period &&
  a.roomIds.length === b.roomIds.length && a.roomIds.every(r => b.roomIds.includes(r))
export const fixed = (d: Data, e: Entry) => e.locked || d.sections.some(s => s.id === e.sectionId && s.locked)
export function applyMoves(d: Data, moves: Move[]) {
  const changed = new Map(moves.map(m => [m.after.id, m.after]))
  d.entries = [...d.entries.map(e => changed.get(e.id) ?? e), ...moves.filter(m => !m.before).map(m => m.after)]
}

export function eligibleSlots(data: Data, term: Term, sid: string, course: Course) {
  const teachers = data.teachers.filter(t => teacherIds(data, sid).includes(t.id))
  const availability = data.availability.filter(a => a.term === term && teachers.some(t => t.id === a.teacherId))
  const rules = applicableBands(data, course, term)
  const mandatory = rules.filter(r => r.severity === 'error')
  const preferred = rules.filter(r => r.severity === 'warning')
  const timeSlots = data.periods.flatMap(p => {
    const block = periodBlock(data.periods, p.id, course.length)
    if (!block.length || mandatory.some(r => outsideBand(block, r.band, r.periods))) return []
    const penalty = preferred.filter(r => outsideBand(block, r.band, r.periods)).length +
      Number(!!course.preferredBand && course.preferredBand !== 'any' && outsideBand(block, course.preferredBand))
    return [{ period: p.id, block, penalty }]
  })
  const slots = DAYS.slice(0, 6).flatMap(day => timeSlots.filter(({ block }) =>
    teachers.every(t => {
      const max = Object.hasOwn(t.maxExceptions, day) ? t.maxExceptions[day] : t.maxPeriod
      return block.every(b => (max == null || b.id <= max) && !availability.some(a =>
        a.teacherId === t.id && a.day === day && a.period === b.id && ['committee', 'ng'].includes(a.status)))
    })).map(({ period, penalty }) => ({ day, period, penalty: penalty + teachers.filter(t => t.offDays.includes(day) ||
      availability.some(a => a.teacherId === t.id && a.day === day && a.period === period && a.status === 'prefer_off')).length })))
  const reason = !timeSlots.length && mandatory.length
    ? `必須時間帯に連続枠がありません（${mandatory.map(r => bandTitle(r, data.periods)).join(' ／ ')}）`
    : !timeSlots.length ? '授業に必要なコマ数を確保できる時限がありません' :
      `${mandatory.length ? '必須時間帯内に' : ''}${teachers.map(t => t.name).join('・') || '担当教員'}の出講可能枠がありません`
  return { slots, reason }
}

function gapCount(d: Data, term: Term, teacherSet: Set<string>) {
  const teacherDays = new Map<string, Set<number>>()
  for (const e of d.entries) {
    if (e.term !== term) continue
    for (const t of teacherIds(d, e.sectionId)) {
      if (!teacherSet.has(t)) continue
      const key = t + e.day
      const times = teacherDays.get(key) ?? new Set<number>()
      periodBlock(d.periods, e.period, e.length).forEach(p => times.add(p.id))
      teacherDays.set(key, times)
    }
  }
  let gaps = 0
  for (const values of teacherDays.values()) {
    if (values.size > 1) gaps += d.periods.filter(p => p.teaching && !values.has(p.id) &&
      p.id > Math.min(...values) && p.id < Math.max(...values)).length
  }
  return gaps
}

export function solve({ data, term, sectionIds, issueKey }: SearchRequest, timeLimit = 2850): SearchResult {
  const deadline = performance.now() + timeLimit
  const expired = () => performance.now() >= deadline
  const base = validate(data, term)
  const baseline = new Set(base.map(x => x.key))
  const target = base.find(x => x.key === issueKey)
  const seeds = [...new Set(sectionIds.length ? sectionIds : target?.sections ?? [])]
  const entries = data.entries.filter(e => e.term === term)
  const existing = new Map(entries.map(e => [e.sectionId, e]))
  const sections = new Map(data.sections.map(s => [s.id, s]))
  const courses = new Map(data.courses.map(c => [c.id, c]))
  const candidates = new Map<string, Candidate>()
  const visited = new Set<string>()
  const reasons = new Set<string>()
  const rank = (a: Candidate, b: Candidate) => a.moves.length - b.moves.length ||
    a.warnings - b.warnings || a.gaps - b.gaps || a.preferences - b.preferences
  const signature = (moves: Move[]) => moves.map(m => [m.after.sectionId, m.after.day, m.after.period, ...m.after.roomIds.slice().sort()].join(':')).sort().join('|')
  const eligible = (sid: string) => {
    const s = sections.get(sid)
    const c = s && courses.get(s.courseId)
    return c && !c.inactive && !s?.inactive && applies(c, term) && !s?.locked ? c : undefined
  }
  const domains = new Map<string, Entry[]>()
  function domain(sid: string): Entry[] {
    const cached = domains.get(sid)
    if (cached) return cached
    const c = eligible(sid)
    const before = existing.get(sid)
    if (!c || before && fixed(data, before)) {
      reasons.add(`${sectionName(data, sid)}：固定中、または学期の対象外です`)
      return []
    }
    const template = before ?? place(sid, term, 'mon', 1, c.length)
    const { slots, reason } = eligibleSlots(data, term, sid, c)
    if (!slots.length) reasons.add(`${sectionName(data, sid)}：${reason}`)
    const sets = roomChoices(data.rooms, c, 12)
    if (!sets.length) reasons.add(`${sectionName(data, sid)}：必要な教室 ${c.roomCount} 室を確保できません`)
    const location = (s: { day: Entry['day']; period: number }) => before && s.day === before.day && s.period === before.period
    slots.sort((a, b) => a.penalty - b.penalty || Number(location(b)) - Number(location(a)))
    const open = slots.flatMap(({ day, period }) => {
      const entry = { ...template, day, period, length: c.length }
      return roomChoices(freeRooms(data, entry), c, 3).map(roomIds => ({ ...entry, roomIds }))
    })
    const swaps = sets.slice(0, 3).flatMap(roomIds => slots.map(({ day, period }) => ({ ...template, day, period, length: c.length, roomIds })))
    const unique = new Map([...open, ...swaps].map(e => [[e.day, e.period, ...e.roomIds.slice().sort()].join('|'), e]))
    const output = [...unique.values()].filter(e => !before || !same(e, before))
    domains.set(sid, output)
    return output
  }

  function inspect(moves: Move[], depth: number, requireAll: boolean) {
    if (expired()) return
    const sig = signature(moves)
    const visitKey = sig + ':' + depth
    if (visited.has(visitKey)) return
    visited.add(visitKey)
    const updated = { ...data, entries: [...data.entries] }
    applyMoves(updated, moves)
    const issues = validate(updated, term)
    const blocking = issues.filter(i => i.level === 'error' && (!baseline.has(i.key) ||
      (target ? i.key === target.key : i.sections.some(s => seeds.includes(s)))))
    const unplaced = requireAll ? seeds.filter(s => !updated.entries.some(e => e.term === term && e.sectionId === s)) : []
    if (blocking.length === 0 && unplaced.length === 0) {
      const affected = new Set(moves.flatMap(m => teacherIds(data, m.after.sectionId)))
      const warnings = issues.filter(i => i.level === 'warning' && !baseline.has(i.key)).length
      const movedEntries = new Set(moves.map(m => m.after.id))
      const preferences = issues.filter(i => i.code === 'time-band' && i.level === 'warning' && i.entries.some(e => movedEntries.has(e))).length +
        moves.reduce((n, m) => n + data.teachers.filter(t => affected.has(t.id) &&
          teacherIds(data, m.after.sectionId).includes(t.id) && t.offDays.includes(m.after.day)).length, 0)
      candidates.set(sig, { moves, warnings, gaps: gapCount(updated, term, affected) - gapCount(data, term, affected), preferences })
      return
    }
    if (depth <= 1) return
    const moved = new Set(moves.map(m => m.after.sectionId))
    const next = [...new Set([...unplaced, ...blocking.flatMap(i => i.sections)])].filter(s => !moved.has(s))
    for (const sid of next) {
      if (expired()) return
      const before = existing.get(sid)
      const firstBefore = moves[0].before
      const related = blocking.some(i => (i.code === 'sync' || i.code === 'pair') && i.sections.includes(sid))
      const choices = domain(sid)
      const preferred = choices.filter(e => moves.some(m => related ? e.day === m.after.day :
        firstBefore && e.day === firstBefore.day && e.period === firstBefore.period))
      const limit = depth === 2 ? 40 : 20
      for (const after of [...new Set([...preferred.slice(0, 24), ...choices.slice(0, limit)])]) {
        if (expired()) return
        inspect([...moves, { before, after }], depth - 1, requireAll)
      }
    }
  }

  const requireAll = !target && seeds.some(s => !existing.has(s))
  if (!seeds.length) return { status: 'exhausted', candidates: [], reasons: ['修正するエラーまたは未配置科目を選択してください'] }
  for (let depth = 1; depth <= 3 && !expired(); depth++) {
    for (const sid of seeds) {
      const before = existing.get(sid)
      const options = domain(sid)
      const limit = depth === 1 ? 160 : depth === 2 ? 85 : 45
      for (const after of options.slice(0, limit)) {
        if (expired()) break
        inspect([{ before, after }], depth, requireAll)
      }
    }
    if (candidates.size >= 3) break
  }
  const top = [...candidates.values()].sort(rank).slice(0, 3)
  if (top.length) return { status: 'ok', candidates: top, reasons: [] }
  const locked = seeds.every(s => !domain(s).length)
  if (target?.day) reasons.add(`${dayText(target.day)}曜：${target.text}`)
  if (expired()) return { status: 'timeout', candidates: [], reasons: [...reasons] }
  return { status: locked ? 'impossible' : 'exhausted', candidates: [], reasons: [...reasons] }
}
