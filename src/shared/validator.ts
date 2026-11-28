import { DAYS, TERMS, applies, dateDay, dayText, minutes, periodBlock, sectionName, slotText, teacherIds } from './model'
import type { Data, Day, Entry, Meeting, Term } from './model'
import { applicableBands, BAND_NAMES, bandTitle, outsideBand } from './time-bands'

export interface Issue {
  key: string; code: string; level: 'error' | 'warning'; text: string
  entries: string[]; sections: string[]; term?: Term; day?: Day; period?: number
}
type Occupancy = {
  id: string; entry?: Entry; section?: string; grade?: number; required?: boolean; term: Term; day: Day; date?: string
  periods: number[]; teachers: string[]; rooms: string[]; title: string
}
const intersects = (a: readonly (string | number)[], b: readonly (string | number)[]) => a.some(value => b.includes(value))
export const meetingDay = (m: Meeting) => m.date ? dateDay(m.date) : m.day

export function loads(d: Data, teacherId: string) {
  const assigned = new Set(d.assignments.filter(a => a.teacherId === teacherId).map(a => a.sectionId))
  const courses = new Map(d.courses.map(c => [c.id, c]))
  const load = { spring: 0, fall: 0 }
  for (const s of d.sections) {
    const c = courses.get(s.courseId)
    if (!c || c.inactive || s.inactive || !assigned.has(s.id)) continue
    for (const term of TERMS) if (applies(c, term)) load[term] += c.length
  }
  return load
}

export function validate(d: Data, termFilter?: Term, errorsOnly = false): Issue[] {
  const issues = new Map<string, Issue>()
  const emit = (code: string, level: Issue['level'], text: string, occ: Occupancy[], extraKey = '', sections: string[] = [], term?: Term) => {
    if (errorsOnly && level === 'warning') return
    const key = [code, ...occ.map(o => o.id).sort(), extraKey].join('|')
    issues.set(key, { key, code, level, text, entries: occ.map(o => o.id),
      sections: [...new Set([...sections, ...occ.flatMap(o => o.section ? [o.section] : [])])],
      term: occ[0]?.term ?? term, day: occ[0]?.day, period: occ[0]?.periods[0] })
  }
  const teachers = new Map(d.teachers.map(t => [t.id, t]))
  const rooms = new Map(d.rooms.map(r => [r.id, r]))
  const courses = new Map(d.courses.map(c => [c.id, c]))
  const sections = new Map(d.sections.map(s => [s.id, s]))
  const occupied: Occupancy[] = []
  const byTermSection = new Map<string, Occupancy>()
  const assignmentIds = new Map<string, string[]>()
  for (const a of d.assignments) {
    const group = assignmentIds.get(a.sectionId) ?? []
    group.push(a.teacherId)
    assignmentIds.set(a.sectionId, group)
  }
  for (const e of d.entries) {
    if (termFilter && e.term !== termFilter) continue
    const s = sections.get(e.sectionId)
    const c = s && courses.get(s.courseId)
    const title = sectionName(d, e.sectionId)
    const p = periodBlock(d.periods, e.period, e.length)
    const grade = c?.grade
    const o: Occupancy = { ...e, entry: e, section: e.sectionId,
      grade: grade === 1 || grade === 2 || grade === 3 || grade === 4 ? grade : undefined, required: c?.required,
      periods: p.length ? p.map(x => x.id) : [e.period], rooms: e.roomIds, teachers: assignmentIds.get(e.sectionId) ?? [], title }
    occupied.push(o)
    const repeated = byTermSection.get(e.term + e.sectionId)
    if (repeated) emit('duplicate', 'error', `${title} が同じ学期に重複しています`, [o, repeated])
    else byTermSection.set(e.term + e.sectionId, o)
    if (!c || !applies(c, e.term) || c.inactive || s?.inactive) emit('course', 'error', `${title} はこの学期に配置できません`, [o])
    if (!p.length || e.length !== c?.length) emit('block', 'error', `${title}：連続コマが昼休み・時間外にかかるか、必要コマ数と異なります`, [o])
    if (c) {
      const preference = c.preferredBand
      if (preference && preference !== 'any' && outsideBand(p, preference)) {
        emit('time-band', 'warning', `${title}：科目の希望時間帯 ${BAND_NAMES[preference]} の範囲外です`, [o], 'course')
      }
      for (const rule of applicableBands(d, c, e.term)) {
        if (outsideBand(p, rule.band, rule.periods)) {
          emit('time-band', rule.severity, `${title}：${bandTitle(rule, d.periods)} の範囲外です`, [o], rule.id)
        }
      }
      const assigned = [...new Set(e.roomIds)].flatMap(r => rooms.get(r) ?? [])
      if (assigned.length < c.roomCount || assigned.length !== e.roomIds.length) {
        emit('rooms', 'warning', `${title}：必要な教室 ${c.roomCount} 室を確認してください`, [o])
      }
      if (c.blackout && assigned.some(r => !r.blackout) || c.pc && assigned.some(r => !r.pc)) {
        emit('equipment', 'warning', `${title}：遮光・PC の設備条件を満たしていません`, [o])
      }
      if (c.weakWifi && assigned.some(r => r.wifi === 'weak')) emit('wifi', 'warning', `${title}：Wi-Fi が弱い教室が含まれています`, [o])
    }
  }
  for (const m of d.meetings) {
    if (termFilter && m.term !== termFilter) continue
    const p = periodBlock(d.periods, m.period, m.length)
    const o: Occupancy = { id: m.id, title: m.title, term: m.term, day: meetingDay(m), date: m.date,
      periods: p.length ? p.map(x => x.id) : [m.period], teachers: m.required, rooms: m.roomId ? [m.roomId] : [] }
    if (!p.length) emit('block', 'error', `${m.title}：会議の時限を確認してください`, [o])
    occupied.push(o)
  }
  const availability = new Map(d.availability.map(a => [[a.teacherId, a.term, a.day, a.period].join('|'), a]))
  const teacherDays = new Map<string, Occupancy[]>()
  for (const [index, o] of occupied.entries()) {
    for (const tid of o.teachers) {
      const t = teachers.get(tid)
      if (!t) continue
      const max = Object.hasOwn(t.maxExceptions, o.day) ? t.maxExceptions[o.day] : t.maxPeriod
      if (max != null && o.entry && o.periods.some(p => p > max)) emit('max', 'error', `${t.name}：${dayText(o.day)}曜は ${max}限まで`, [o], tid)
      if (t.offDays.includes(o.day) || o.periods.some(p => availability.get([tid, o.term, o.day, p].join('|'))?.status === 'prefer_off')) {
        emit('off', 'warning', `${t.name}：希望空き枠に ${o.title} が入っています`, [o], tid)
      }
      for (const p of o.periods) {
        const a = availability.get([tid, o.term, o.day, p].join('|'))
        if (a?.status === 'ng' || a?.status === 'committee' && !!o.entry) {
          emit(a.status, 'error', `${t.name}：${slotText({ day: o.day, period: p })} は ${a.label || (a.status === 'ng' ? '出講不可' : '教務委員会')}`, [o], tid + p)
        }
      }
      if (t.enforceSpan) {
        const key = [tid, o.term, o.day].join('|')
        const day = teacherDays.get(key) ?? []
        day.push(o); teacherDays.set(key, day)
      }
    }
    for (const b of occupied.slice(index + 1)) {
      if (o.term !== b.term || o.day !== b.day || o.date && b.date && o.date !== b.date || !intersects(o.periods, b.periods)) continue
      const sharedTeachers = o.teachers.filter(t => b.teachers.includes(t))
      for (const tid of sharedTeachers) emit('teacher', 'error', `${teachers.get(tid)?.name}：${o.title} ／ ${b.title} が重複`, [o, b], tid)
      for (const rid of o.rooms.filter(r => b.rooms.includes(r))) emit('room', 'error', `${rooms.get(rid)?.code}：${o.title} ／ ${b.title} が重複`, [o, b], rid)
      const sa = o.section ? sections.get(o.section) : undefined
      const sb = b.section ? sections.get(b.section) : undefined
      const concurrentSections = sa && sb && (sa.courseId === sb.courseId ||
        !!sa.sync && sa.sync === sb.sync || sa.pairId === sb.id || sb.pairId === sa.id)
      if (o.grade && o.grade === b.grade && (o.required || b.required) && !concurrentSections) {
        const text = o.required && b.required
          ? `${o.grade}年の必修：${o.title} ／ ${b.title} が重複`
          : `${o.grade}年の必修と重複：${o.required ? o.title : b.title} ／ ${o.required ? b.title : o.title}`
        emit('grade', 'error', text, [o, b])
      }
    }
  }
  const periodTimes = new Map(d.periods.map(p => [p.id, p]))
  for (const [key, occurrences] of teacherDays) {
    const [tid] = key.split('|')
    const dates = [...new Set(occurrences.flatMap(o => o.date ? [o.date] : []))]
    for (const date of ['', ...dates]) {
      const slots = occurrences.filter(o => !o.date || o.date === date).flatMap(o =>
        o.periods.flatMap(p => { const time = periodTimes.get(p); return time ? [{ o, start: minutes(time.start), end: minutes(time.end) }] : [] }))
      if (!slots.length) continue
      const first = slots.reduce((a, b) => a.start <= b.start ? a : b)
      const last = slots.reduce((a, b) => a.end >= b.end ? a : b)
      if (last.end - first.start > d.spanMinutes) {
        emit('span', 'error', `${teachers.get(tid)?.name}：始業から終業まで ${last.end - first.start} 分（上限 ${d.spanMinutes} 分）`,
          [...new Set([first.o, last.o])], tid)
      }
    }
  }
  for (const term of termFilter ? [termFilter] : TERMS) {
    const sync = new Map<string, string[]>()
    for (const s of d.sections) {
      const c = courses.get(s.courseId)
      if (!c || c.inactive || s.inactive || !applies(c, term)) continue
      const count = assignmentIds.get(s.id)?.length ?? 0
      const quota = s.teacherCount ?? c.teacherCount
      if (count !== quota) {
        const o = byTermSection.get(term + s.id)
        emit('staff', 'warning', `${sectionName(d, s.id)}：担当 ${count}/${quota} 人`, o ? [o] : [], s.id + term, [s.id], term)
      }
      if (s.sync) {
        const g = sync.get(s.sync) ?? []; g.push(s.id); sync.set(s.sync, g)
      }
      if (s.pairId) {
        const a = byTermSection.get(term + s.id)
        const b = byTermSection.get(term + s.pairId)
        if (!a && !b) continue
        if (!a || !b || !b.entry || !a.entry || a.day !== b.day ||
            Math.abs(d.periods.findIndex(p => p.id === a.entry!.period) - d.periods.findIndex(p => p.id === b.entry!.period)) > 1) {
          const ids = [s.id, s.pairId].sort()
          emit('pair', 'error', `${sectionName(d, ids[0])} ／ ${sectionName(d, ids[1])}：表裏ペアの配置を確認してください`,
            [a, b].filter((x): x is Occupancy => !!x), ids.join('|') + term, ids, term)
        }
      }
    }
    for (const [name, ids] of sync) {
      const scheduled = ids.flatMap(s => byTermSection.get(term + s) ?? [])
      if (scheduled.length && (scheduled.length !== ids.length ||
        scheduled.some(s => s.day !== scheduled[0].day || s.entry?.period !== scheduled[0].entry?.period))) {
        emit('sync', 'error', `${name}：同時開講するクラスの開始時限が揃っていません`, scheduled, name + term, ids, term)
      }
    }
  }
  for (const t of d.teachers) {
    if (errorsOnly || !t.fullTime) continue
    const load = loads(d, t.id)
    if (Math.max(load.spring, load.fall) >= 4 && Math.abs(load.spring - load.fall) >= 4) {
      emit('balance', 'warning', `${t.name}：前期 ${load.spring} コマ・後期 ${load.fall} コマ`, [], t.id)
    }
  }
  return [...issues.values()].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'))
}

export function freeTimes(d: Data, term: Term, required: string[], optional: string[], date = '') {
  const assigned = new Map(d.entries.map(e => [e.id, teacherIds(d, e.sectionId)]))
  return DAYS.slice(0, 6).flatMap(day => d.periods.filter(p => p.teaching).map(p => {
    const busy = new Set(d.availability.filter(a =>
      a.term === term && a.day === day && a.period === p.id && ['ng', 'committee'].includes(a.status)).map(a => a.teacherId))
    for (const e of d.entries) if (e.term === term && e.day === day &&
      periodBlock(d.periods, e.period, e.length).some(x => x.id === p.id)) assigned.get(e.id)?.forEach(t => busy.add(t))
    for (const m of d.meetings) if (m.term === term && meetingDay(m) === day && (!date || !m.date || m.date === date) &&
      periodBlock(d.periods, m.period, m.length).some(x => x.id === p.id)) m.required.forEach(t => busy.add(t))
    return { day, period: p.id, required: required.filter(t => !busy.has(t)).length,
      optional: optional.filter(t => !busy.has(t)).length, available: [...required, ...optional].filter(t => !busy.has(t)) }
  }))
}
