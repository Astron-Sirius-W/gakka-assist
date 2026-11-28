import { blank, id, MILESTONES, newCourse, newRoom, newSection, newStudent, newTeacher, place } from './model'
import type { Data, Day } from './model'

export function demo(photoDir = ''): Data {
  const d = blank()
  d.teachers = ['青山 美咲', '星野 直人', '森川 由佳', '藤原 遼'].map((name, i) =>
    ({ ...newTeacher(), name, code: 'T' + (i + 1), quota: i === 3 ? 2 : 7, role: i === 3 ? '非常勤講師' : '専任教員', fullTime: i !== 3 }))
  d.teachers[1].maxPeriod = 4
  d.teachers[2].offDays = ['mon']
  d.rooms = [
    { ...newRoom(), code: '401', name: 'デザイン実習室', floor: 4, capacity: 42, blackout: true },
    { ...newRoom(), code: '402', name: 'メディア実習室', floor: 4, capacity: 40, pc: true, wifi: 'strong' },
    { ...newRoom(), code: '301', name: '第1講義室', floor: 3, capacity: 64, wifi: 'weak' },
    { ...newRoom(), code: '404', name: '演習室', floor: 4, capacity: 30, blackout: true, pc: true },
  ]
  d.rooms[0].adjacent = [d.rooms[1].id]
  d.rooms[1].adjacent = [d.rooms[0].id, d.rooms[3].id]
  const lessons: [string, Day, number, number, number, number, number][] = [
    ['デザイン基礎演習', 'mon', 1, 2, 1, 0, 0],
    ['映像デザイン演習', 'tue', 3, 2, 2, 0, 0],
    ['情報リテラシー', 'mon', 1, 1, 1, 1, 0],
    ['サウンドデザイン演習', 'wed', 3, 1, 3, 2, 2],
    ['メディア表現', 'thu', 4, 1, 2, 1, 3],
    ['専門セミナー', 'fri', 3, 1, 4, 3, 0],
    ['デザイン論', 'tue', 1, 1, 1, 3, 2],
    ['データサイエンス概論', 'thu', 5, 1, 1, 2, 1],
    ['造形と文化', 'fri', 2, 1, 3, 1, 3],
  ]
  lessons.forEach(([name, day, period, length, grade, room, teacher], i) => {
    const term = i > 6 ? 'fall' : 'spring'
    const c = { ...newCourse(term), name, grade, length, required: i < 3,
      phase: i < 2 ? i + 1 : 6, weakWifi: i === 3,
      category: length === 2 ? '演習(2コマ)' : i === 5 ? 'セミナー' : i === 6 ? '専門講義' : '演習(1コマ)' }
    const s = newSection(c.id, i === 1 ? 'A' : '')
    d.courses.push(c); d.sections.push(s)
    d.assignments.push({ id: id(), sectionId: s.id, teacherId: d.teachers[teacher].id, role: i % 2 ? '●' : '◎' })
    if (i !== 8) d.entries.push({ ...place(s.id, term, day, period, length), roomIds: [d.rooms[room].id], locked: i === 1 })
  })
  const group = { id: id(), name: '青山研究室', teacherId: d.teachers[0].id, photoDir }
  d.groups.push(group)
  const names = ['相沢', '安藤', '石原', '井田', '大西', '小笠原', '加賀', '片山', '川原', '木村', '小谷', '佐伯', '高井', '森田']
  d.students = names.map((name, index) => ({ ...newStudent(group.id), name: name + '（架空）',
    number: String(index + 1).padStart(2, '0'), grade: index % 4 === 0 ? '4' : '3',
    preferred: [{ day: index % 2 ? 'wed' : 'thu', period: index % 5 + 1 }], length: index % 5 === 0 ? 2 : 1 }))
  MILESTONES.forEach((label, order) => d.milestones.push({ id: id(), groupId: group.id, label, order, due: '' }))
  d.meetings.push({ id: id(), title: '学科会議', day: 'wed', term: 'spring', date: '', length: 1, period: 4,
    roomId: d.rooms[0].id, required: d.teachers.slice(0, 3).map(t => t.id), optional: [d.teachers[3].id] })
  return d
}
