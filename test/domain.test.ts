import assert from 'node:assert/strict'
import { test } from 'node:test'
import { autoSchedule } from '../src/shared/batch-schedule'
import { blank, id, newCourse, newRoom, newSection, newStudent, newTeacher, place } from '../src/shared/model'
import type { Course, Data, Day, Meeting, Student } from '../src/shared/model'
import { applyMoves, solve } from '../src/shared/solver'
import { validate, freeTimes } from '../src/shared/validator'
import { planZemi, zemiClasses } from '../src/shared/zemi'

function fixture() {
  const d = blank()
  const t = { ...newTeacher(), name: '架空教員' }
  const r = { ...newRoom(), code: '101' }
  d.teachers.push(t); d.rooms.push(r)
  function course(day: Day, period: number, length = 1) {
    const c: Course = { ...newCourse(), name: `架空科目 ${d.courses.length + 1}`, grade: 1, required: true, length }
    const s = newSection(c.id)
    const e = { ...place(s.id, 'spring', day, period, length), roomIds: [r.id] }
    d.courses.push(c); d.sections.push(s); d.entries.push(e)
    d.assignments.push({ id: id(), sectionId: s.id, teacherId: t.id, role: '●' })
    return { c, s, e }
  }
  return { d, t, r, course }
}
const codes = (d: Data) => validate(d, 'spring').map(i => i.code)

test('teacher, room, required grade overlap, and meeting use the same rule engine', () => {
  const { d, t, r, course } = fixture()
  const { e } = course('mon', 1, 2)
  course('mon', 2)
  const meeting: Meeting = { id: id(), title: '架空会議', term: 'spring', day: 'mon', date: '2026-04-06',
    period: 1, length: 1, required: [t.id], optional: [], roomId: r.id }
  d.meetings.push(meeting)
  for (const code of ['teacher', 'room', 'grade']) assert.ok(codes(d).includes(code), code)
  assert.ok(validate(d).find(i => i.code === 'teacher' && i.entries.includes(e.id) && i.entries.includes(meeting.id)))
  assert.equal(freeTimes(d, 'spring', [t.id], [], meeting.date).find(x => x.day === 'mon' && x.period === 1)?.required, 0)
  assert.ok(freeTimes(d, 'spring', [t.id], []).every(x => x.period !== 0))
})

test('a graded required lesson excludes same-grade electives across its full block', () => {
  const { d, course } = fixture()
  const required = course('mon', 1, 2)
  required.c.name = '架空基礎演習'
  const elective = course('mon', 2)
  elective.c.name = '架空選択講義'
  elective.c.required = false
  const gradeIssues = () => validate(d, 'spring').filter(i => i.code === 'grade')
  const description = '1年の必修と重複：架空基礎演習 ／ 架空選択講義'
  assert.deepEqual(gradeIssues().map(i => [i.level, i.text]), [['error', description]])
  d.entries.reverse()
  assert.equal(gradeIssues()[0].text, description)
  elective.c.required = true
  assert.match(gradeIssues()[0].text, /1年の必修：.+が重複/)
  elective.c.required = false
  required.c.required = false
  assert.equal(gradeIssues().length, 0)
  required.c.required = true
  for (const grade of [null, 2, 5]) {
    elective.c.grade = grade
    assert.equal(gradeIssues().length, 0)
  }
  elective.c.grade = 1
  elective.e.period = 3
  assert.equal(gradeIssues().length, 0)
  elective.e.period = 2
  elective.e.term = 'fall'
  assert.ok(!validate(d).some(i => i.code === 'grade'))
})

test('required overlaps exempt parallel classes, synchronized groups and either direction of a paired link', () => {
  for (const relationship of ['same-course', 'sync', 'pair-forward', 'pair-reverse'] as const) {
    const { d, course } = fixture()
    const a = course('mon', 1), b = course('mon', 1)
    if (relationship === 'same-course') b.s.courseId = a.c.id
    if (relationship === 'sync') a.s.sync = b.s.sync = '架空の同時開講'
    if (relationship === 'pair-forward') a.s.pairId = b.s.id
    if (relationship === 'pair-reverse') b.s.pairId = a.s.id
    const other = newTeacher(), otherRoom = newRoom()
    d.teachers.push(other); d.rooms.push(otherRoom)
    d.assignments[1].teacherId = other.id
    b.e.roomIds = [otherRoom.id]
    assert.deepEqual(validate(d, 'spring', true), [], relationship)
  }
})

test('batch placement and local repair avoid a locked same-grade required block', () => {
  const { d, course } = fixture()
  const required = course('mon', 1, 2), elective = course('mon', 2)
  required.e.locked = true
  elective.c.required = false
  const other = newTeacher(), otherRoom = newRoom()
  d.teachers.push(other); d.rooms.push(otherRoom)
  d.assignments[1].teacherId = other.id
  elective.e.roomIds = [otherRoom.id]
  const avoidsBlock = (entry: typeof elective.e) => entry.day !== 'mon' || ![1, 2].includes(entry.period)
  const issue = validate(d, 'spring', true).find(i => i.code === 'grade')!
  assert.ok(issue)
  const local = solve({ data: d, term: 'spring', sectionIds: [], issueKey: issue.key })
  assert.equal(local.status, 'ok')
  assert.ok(local.candidates.every(c => c.moves.length === 1 && avoidsBlock(c.moves[0].after)))
  const unplaced = autoSchedule({ ...d, entries: [required.e] }, 'spring', 'unplaced')
  const rebuilt = autoSchedule(d, 'spring', 'rebuild')
  for (const result of [unplaced, rebuilt]) {
    assert.deepEqual(result.entries.find(e => e.id === required.e.id), required.e)
    assert.ok(avoidsBlock(result.entries.find(e => e.sectionId === elective.s.id)!))
    assert.deepEqual(result.failures, [])
  }
})

test('batch scheduling prioritizes graded required courses, with double periods first', () => {
  const { d, course } = fixture()
  const elective = course('mon', 1), single = course('mon', 1), double = course('mon', 1, 2)
  elective.c.phase = 1
  elective.c.required = false
  single.c.phase = 2
  double.c.phase = 6
  const result = autoSchedule({ ...d, entries: [] }, 'spring', 'unplaced')
  assert.deepEqual(result.entries.map(e => e.sectionId), [double.s.id, single.s.id, elective.s.id])
})

test('7.5 h, maximum period overrides, NG, committee, and lunch crossings', () => {
  const { d, t, course } = fixture()
  const one = course('mon', 1)
  const five = course('mon', 5)
  assert.ok(codes(d).includes('span'))
  d.spanMinutes = 540
  assert.ok(!codes(d).includes('span'))
  t.maxPeriod = 4
  assert.ok(codes(d).includes('max'))
  t.maxExceptions = { mon: null }
  assert.ok(!codes(d).includes('max'))
  d.availability.push({ id: id(), teacherId: t.id, term: 'spring', day: 'mon', period: 5, status: 'ng', label: '' })
  assert.ok(codes(d).includes('ng'))
  d.availability[0].status = 'committee'
  assert.ok(codes(d).includes('committee'))
  course('wed', 2, 2)
  assert.ok(codes(d).includes('block'))
  five.e.period = 6
  one.e.period = 2
  d.spanMinutes = 450
  assert.ok(codes(d).includes('span'))
})

test('synchronized sections, facing pairs, staffing and equipment', () => {
  const { d, t, r, course } = fixture()
  const a = course('mon', 1)
  const b = course('mon', 4)
  t.offDays.push('mon')
  r.wifi = 'weak'
  a.s.pairId = b.s.id; b.s.pairId = a.s.id
  a.s.sync = '架空同時開講'; b.s.sync = a.s.sync
  a.c.teacherCount = 2; a.c.blackout = true; a.c.pc = true; a.c.weakWifi = true; a.c.roomCount = 2
  for (const code of ['off', 'pair', 'sync', 'wifi', 'equipment', 'rooms', 'staff']) assert.ok(codes(d).includes(code), code)
  const next = { ...newRoom(), code: '102' }
  d.rooms.push(next)
  a.e.roomIds.push(next.id)
  b.e.period = 1
  for (const code of ['pair', 'sync', 'rooms']) assert.ok(!codes(d).includes(code), code)
})

test('batch scheduling places all eligible lessons after clearing and reports partial failures without mutating data', () => {
  const { d, course } = fixture()
  const rows = Array.from({ length: 15 }, () => course('mon', 1))
  const other = newRoom()
  d.rooms.push(other)
  rows[0].c.roomCount = 2
  rows[14].c.roomCount = 3
  rows[13].s.locked = true
  d.entries = []
  const before = structuredClone(d)
  const result = autoSchedule(d, 'spring', 'unplaced')
  assert.equal(result.timedOut, false)
  assert.equal(result.entries.length, 13)
  assert.deepEqual(new Set(result.entries.find(e => e.sectionId === rows[0].s.id)?.roomIds), new Set(d.rooms.map(r => r.id)))
  assert.deepEqual(result.failures.map(f => f.sectionId), [rows[14].s.id])
  assert.match(result.failures[0].reason, /教室.*3.*室/)
  assert.deepEqual(d, before)
  assert.equal(validate({ ...d, entries: result.entries }, 'spring').filter(i => i.level === 'error').length, 0)
})

test('rooms-only keeps times and both lock types, and rebuild preserves locked placements', () => {
  const { d, r, course } = fixture()
  const locked = course('mon', 1)
  locked.e.locked = true
  const lockedSection = course('tue', 1)
  lockedSection.s.locked = true
  const movable = course('wed', 3)
  const pc = { ...newRoom(), pc: true }
  d.rooms.push(pc)
  movable.c.pc = true
  movable.c.preferredRooms = [r.id]
  const rooms = autoSchedule(d, 'spring', 'rooms')
  assert.deepEqual(rooms.entries.map(e => [e.day, e.period]), d.entries.map(e => [e.day, e.period]))
  assert.deepEqual(rooms.entries.find(e => e.id === movable.e.id)?.roomIds, [pc.id])
  for (const plan of [rooms, autoSchedule(d, 'spring', 'rebuild')]) {
    assert.deepEqual(plan.entries.find(e => e.id === locked.e.id), locked.e)
    assert.deepEqual(plan.entries.find(e => e.id === lockedSection.e.id), lockedSection.e)
    assert.deepEqual(plan.failures, [])
  }
})

test('worker search proposals fix the targeted issue without mutating draft or locked entries', () => {
  const { d, course } = fixture()
  const a = course('mon', 1)
  const b = course('mon', 1)
  a.e.locked = true
  const issue = validate(d).find(i => i.code === 'teacher')!
  const snapshot = structuredClone(d)
  const result = solve({ data: d, term: 'spring', sectionIds: [], issueKey: issue.key }, 1000)
  assert.equal(result.status, 'ok')
  assert.equal(result.candidates.length, 3)
  assert.deepEqual(d, snapshot)
  assert.ok(result.candidates.every(c => c.moves.every(m => m.after.id === b.e.id)))
  applyMoves(d, result.candidates[0].moves)
  assert.ok(!validate(d).some(i => i.key === issue.key))
})

test('a linked lesson may require a two-entry chain to be placed', () => {
  const { d, course } = fixture()
  const a = course('mon', 1)
  const b = course('tue', 2)
  const second = newTeacher()
  const room = newRoom()
  d.teachers.push(second); d.rooms.push(room)
  d.assignments[1].teacherId = second.id
  d.entries = []
  a.s.sync = '同時開講'; b.s.sync = a.s.sync
  const answer = solve({ data: d, term: 'spring', sectionIds: [a.s.id] })
  assert.ok(answer.candidates.length)
  assert.equal(answer.candidates[0].moves.length, 2)
  const [x, y] = answer.candidates[0].moves.map(m => m.after)
  assert.equal(x.day + x.period, y.day + y.period)
  applyMoves(d, answer.candidates[0].moves)
  assert.ok(!validate(d).some(i => i.level === 'error'))
})

test('hard impossibility is reported separately from the deadline', () => {
  const { d, t, course } = fixture()
  const a = course('mon', 1)
  d.entries = []
  t.maxPeriod = 1
  for (const day of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const) {
    d.availability.push({ id: id(), teacherId: t.id, term: 'spring', day, period: 1, status: 'ng', label: '' })
  }
  assert.equal(solve({ data: d, term: 'spring', sectionIds: [a.s.id] }).status, 'impossible')
  assert.equal(solve({ data: d, term: 'spring', sectionIds: [a.s.id] }, -1).status, 'timeout')
})

test('semester zemi planning preserves existing appointments and skips class and holiday slots', () => {
  const { d, t, course } = fixture()
  course('mon', 1, 2)
  const groupId = id()
  const g = { id: groupId, name: '架空研究室', teacherId: t.id, photoDir: '' }
  const student = { ...newStudent(groupId), name: '架空学生', preferred: [{ day: 'mon' as const, period: 1 }, { day: 'tue' as const, period: 3 }], length: 2 }
  d.groups.push(g); d.students.push(student)
  d.overrides.push({ id: id(), groupId, date: '2026-11-03', holiday: true, remark: '祝日' })
  const output = planZemi(d, groupId, 'spring', '2026-11-02', 2)
  assert.equal(output.skipped, 1)
  assert.equal(output.planned[0].date, '2026-11-10')
  assert.equal(zemiClasses(d, groupId, 'spring', '2026-11-02').length, 1)
  d.zemi.push(output.planned[0])
  assert.equal(planZemi(d, groupId, 'spring', '2026-11-02', 2).planned.length, 0)
})

test('zemi intervals and start weeks select the expected weeks and fall back inside the same week', () => {
  const { d, t } = fixture()
  const groupId = id()
  d.groups.push({ id: groupId, name: '架空研究室', teacherId: t.id, photoDir: '' })
  const student: Student = { ...newStudent(groupId), number: '007', name: '架空学生',
    meetingInterval: 2, meetingStartWeek: 2,
    preferred: [{ day: 'tue', period: 1 }, { day: 'wed', period: 1 }] }
  d.students.push(student)
  for (const date of ['2026-11-10', '2026-12-08', '2026-12-09']) {
    d.overrides.push({ id: id(), groupId, date, holiday: true, remark: '休講' })
  }
  const result = planZemi(d, groupId, 'spring', '2026-11-02', 6)
  assert.deepEqual(result.planned.map(e => e.date), ['2026-11-11', '2026-11-24'])
  assert.equal(result.skipped, 1)
  student.meetingInterval = 4
  assert.deepEqual(planZemi(d, groupId, 'spring', '2026-11-02', 5).planned.map(e => e.date), ['2026-11-11'])
})

test('time bands scope by term, grade, length and category and validate every occupied period', () => {
  const { d, course } = fixture()
  const short = course('mon', 3)
  short.c.grade = 2
  const long = course('tue', 4, 2)
  long.c.grade = 2
  const unrelated = course('wed', 3)
  const group = short.c.category
  d.timeBandRules.push(
    { id: id(), term: 'spring', grade: 2, length: 1, category: group, band: 'morning', periods: [], severity: 'warning', enabled: true },
    { id: id(), term: 'both', grade: null, length: 2, category: '', band: 'custom', periods: [3, 4], severity: 'error', enabled: true },
    { id: id(), term: 'fall', grade: null, length: null, category: '', band: 'morning', periods: [], severity: 'error', enabled: true },
  )
  unrelated.c.preferredBand = 'morning'
  assert.deepEqual(validate(d).filter(i => i.code === 'time-band').map(i => [i.entries[0], i.level]),
    [[long.e.id, 'error'], [short.e.id, 'warning'], [unrelated.e.id, 'warning']])
  d.timeBandRules[0].enabled = false
  long.e.period = 3
  assert.deepEqual(validate(d).filter(i => i.code === 'time-band').map(i => i.entries[0]), [unrelated.e.id])
  d.timeBandRules[0].enabled = true
  short.c.category = '英語'
  unrelated.c.preferredBand = 'any'
  assert.ok(!validate(d).some(i => i.code === 'time-band'))
})

test('solver obeys mandatory bands, prioritizes preferences and explains empty custom windows', () => {
  const { d, course } = fixture()
  const row = course('mon', 5, 2)
  d.entries = []
  const hard = { id: id(), term: 'both' as const, grade: null, length: 2, category: '', band: 'afternoon' as const,
    periods: [], severity: 'error' as const, enabled: true }
  d.timeBandRules.push(hard, { ...hard, id: id(), band: 'custom', periods: [4, 5], severity: 'warning' })
  const answer = solve({ data: d, term: 'spring', sectionIds: [row.s.id] })
  assert.equal(answer.status, 'ok')
  assert.equal(answer.candidates.length, 3)
  assert.ok(answer.candidates.every(c => c.moves[0].after.period === 4))
  d.timeBandRules[0] = { ...hard, band: 'custom', periods: [3, 5] }
  const blocked = solve({ data: d, term: 'spring', sectionIds: [row.s.id] })
  assert.equal(blocked.status, 'impossible')
  assert.match(blocked.reasons.join(' '), /必須時間帯に連続枠がありません/)
})
