import type { Student } from './model'
import { studentNameKey, studentNumberKey } from './roster-paste'

export const PHOTO_EXTENSION = /\.(jpe?g|png|webp)$/i
type Person = Pick<Student, 'id' | 'number' | 'name' | 'photoFilename' | 'photoPath'>
export const namedPhoto = (files: string[], name: string) => {
  if (files.includes(name)) return name
  const matches = files.filter(f => studentNumberKey(f) === studentNumberKey(name))
  return matches.length === 1 ? matches[0] : undefined
}

function includesNumber(stem: string, number: string) {
  if (!number) return false
  for (let i = stem.indexOf(number); i !== -1; i = stem.indexOf(number, i + 1)) {
    if (/\d/u.test(number[0]) && /\d/u.test(stem[i - 1] ?? '')) continue
    if (/\d/u.test(number.at(-1) ?? '') && /\d/u.test(stem[i + number.length] ?? '')) continue
    return true
  }
  return false
}

export function assignPhotos(fileList: string[], students: Person[], reserved = new Set<string>()) {
  const files = fileList.filter(f => PHOTO_EXTENSION.test(f))
  const matches = new Map<string, string>()
  const excluded = new Set(reserved)
  for (const s of students) {
    if (s.photoPath || !s.photoFilename) continue
    const file = namedPhoto(files, s.photoFilename.split(/[\\/]/u).pop() ?? '')
    if (file) { matches.set(s.id, file); excluded.add(file) }
  }
  const claims = new Map<string, { id: string; score: number; unique: boolean }[]>()
  const nameCounts = new Map<string, number>()
  for (const s of students) {
    const name = studentNameKey(s.name)
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }
  const candidates = files.filter(f => !excluded.has(f)).map(file => {
    const stem = file.replace(PHOTO_EXTENSION, '')
    return { file, number: studentNumberKey(stem), name: studentNameKey(stem) }
  })
  for (const s of students) {
    if (s.photoFilename || s.photoPath) continue
    const number = studentNumberKey(s.number)
    const name = studentNameKey(s.name)
    const ranked = candidates.map(c => {
      const nameMatch = !!name && c.name.includes(name)
      const score = number && c.number === number ? 5 : includesNumber(c.number, number) ? 3 : 0
      return { file: c.file, score: score + Number(nameMatch && (score > 0 || nameCounts.get(name) === 1)) }
    })
    const best = ranked.reduce((score, r) => Math.max(score, r.score), 0)
    if (!best) continue
    const top = ranked.filter(r => r.score === best)
    for (const { file } of top) {
      const list = claims.get(file) ?? []
      list.push({ id: s.id, score: best, unique: top.length === 1 })
      claims.set(file, list)
    }
  }
  for (const [file, list] of claims) {
    list.sort((a, b) => b.score - a.score)
    if (list[0].unique && list[0].score !== list[1]?.score) matches.set(list[0].id, file)
  }
  return matches
}
