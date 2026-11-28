import { dateDay, periodBlock } from './model'
import type { Course, Data, Entry, Room } from './model'

export function roomChoices(rooms: Room[], course: Course, limit = 12): string[][] {
  if (course.roomCount > rooms.length) return []
  type Choice = { rooms: Room[]; equipment: number; preferred: number; adjacent: number }
  const layers: Choice[][] = Array.from({ length: course.roomCount + 1 }, () => [])
  layers[0].push({ rooms: [], equipment: 0, preferred: 0, adjacent: 0 })
  const order = (a: Choice, b: Choice) => a.equipment - b.equipment || b.preferred - a.preferred || b.adjacent - a.adjacent
  const beamWidth = Math.max(limit, 16)
  for (const room of rooms) {
    const equipment = Number(course.pc && !room.pc) + Number(course.blackout && !room.blackout) + Number(course.weakWifi && room.wifi === 'weak')
    const preferred = Number(course.preferredRooms.includes(room.id))
    for (let size = course.roomCount; size > 0; size--) {
      const added = layers[size - 1].map(previous => ({
        rooms: [...previous.rooms, room], equipment: previous.equipment + equipment, preferred: previous.preferred + preferred,
        adjacent: previous.adjacent + previous.rooms.filter(r => r.adjacent?.includes(room.id) || room.adjacent?.includes(r.id)).length,
      }))
      layers[size] = [...layers[size], ...added].sort(order).slice(0, size === course.roomCount ? limit : beamWidth)
    }
  }
  return layers[course.roomCount].map(value => value.rooms.map(room => room.id))
}

export function freeRooms(data: Data, entry: Entry) {
  const periods = periodBlock(data.periods, entry.period, entry.length)
  if (!periods.length) return []
  const overlaps = (period: number, length: number) => {
    const block = periodBlock(data.periods, period, length)
    return periods.some(p => block.length ? block.includes(p) : p.id === period)
  }
  const busy = new Set(data.entries.filter(e => e.id !== entry.id && e.term === entry.term &&
    e.day === entry.day && overlaps(e.period, e.length)).flatMap(e => e.roomIds))
  for (const meeting of data.meetings) {
    if (meeting.term === entry.term && (meeting.date ? dateDay(meeting.date) : meeting.day) === entry.day &&
      overlaps(meeting.period, meeting.length)) busy.add(meeting.roomId)
  }
  return data.rooms.filter(room => !busy.has(room.id))
}

export function selectRoomIds(data: Data, entry: Entry) {
  const section = data.sections.find(item => item.id === entry.sectionId)
  const course = data.courses.find(item => item.id === section?.courseId)
  return course && roomChoices(freeRooms(data, entry), course)[0]
}
