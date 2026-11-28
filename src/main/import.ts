import ExcelJS from 'exceljs'
import { basename } from 'node:path'
import { stat } from 'node:fs/promises'
import { blank, newCourse, newSection, newStudent, newTeacher } from '../shared/model'
import type { Data } from '../shared/model'
import type { ImportPreview, RosterBookPreview, Template } from '../shared/io-types'
import { studentImportFields, studentImportRow } from '../shared/roster-paste'
import { templateColumns } from './template-guide'

const text = (value: unknown) => value == null ? '' : String(value).trim()
const numeric = (v: unknown, fallback: number) => text(v) && Number.isFinite(Number(v)) ? Number(v) : fallback
const trueValues = new Set(['1', 'true', 'y', 'yes', '○', '◯', '〇', 'はい', '有', 'あり', '必修', '常勤'])
const falseValues = new Set(['', '0', 'false', 'n', 'no', '×', '✕', 'いいえ', '無', 'なし'])
function boolean(value: string, label: string, row: number, notes: string[]) {
  const normalized = value.normalize('NFKC').toLowerCase()
  if (trueValues.has(normalized)) return true
  if (!falseValues.has(normalized)) notes.push(`${row} 行目：${label}「${value}」を解釈できませんでした。`)
  return false
}
const normal = (s: string) => s.normalize('NFKC').replace(/[\s・]/g, '')
const split = (s: string) => s.split(/[,、，]/).map(x => x.trim()).filter(Boolean)

async function checkWorkbookSize(path: string) {
  const info = await stat(path)
  if (info.size > 30 * 1024 * 1024) throw new Error('30 MB 以下の Excel ファイルを選択してください。')
}

async function readTemplateRows(path: string, kind: Template) {
  await checkWorkbookSize(path)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  const sheet = wb.worksheets[0]
  const columns = templateColumns[kind]
  if (!sheet || columns.some(([h], index) => {
    const heading = sheet.getRow(1).getCell(index + 1).text.trim()
    return heading !== h && !(kind === 'courses' && h === 'クラス' && heading === '分班')
  })) {
    throw new Error('テンプレートと列見出しが一致しません。')
  }
  const rows: { index: number; cells: string[] }[] = []
  sheet.eachRow((row, index) => {
    if (index === 1) return
    const cells = columns.map((_, i) => row.getCell(i + 1).text.trim())
    if (cells.some(Boolean)) rows.push({ index, cells })
  })
  return rows
}

export async function readRosterBook(path: string): Promise<RosterBookPreview> {
  const rows = await readTemplateRows(path, 'students')
  return { name: basename(path), rows: rows.map(({ index, cells }) => studentImportRow(index, cells)) }
}

export async function importBook(path: string, kind: Template): Promise<ImportPreview> {
  const name = basename(path)
  const data = blank()
  const notes: string[] = []
  for (const { index, cells } of await readTemplateRows(path, kind)) {
    if (kind === 'teachers') {
      if (!cells[1]) { notes.push(`${index} 行目：氏名が空欄です`); continue }
      const t = newTeacher()
      Object.assign(t, { code: cells[0], name: cells[1], furigana: cells[2], role: cells[3] || '教員',
        fullTime: boolean(cells[4], '常勤', index, notes), quota: Math.max(0, numeric(cells[5], 0)),
        enforceSpan: boolean(cells[6], '7.5H制限', index, notes), maxPeriod: /^[1-6]$/.test(cells[7]) ? Number(cells[7]) : null })
      data.teachers.push(t)
    } else if (kind === 'courses') {
      if (!cells[0]) { notes.push(`${index} 行目：科目名が空欄です`); continue }
      const c = newCourse(cells[1] === '後期' ? 'fall' : 'spring')
      if (cells[1] === '通年') c.term = 'full_year'
      Object.assign(c, { name: cells[0], category: cells[2] || '専門講義', grade: /^[1-4]$/.test(cells[3]) ? Number(cells[3]) : null,
        length: cells[4] === '2' ? 2 : 1, teacherCount: Math.max(0, Math.trunc(numeric(cells[5], 1))),
        roomCount: Math.max(1, Math.trunc(numeric(cells[6], 1))), required: boolean(cells[7], '必修', index, notes) })
      data.courses.push(c)
      const suffixes = [...new Set(split(cells[8]))]
      data.sections.push(...(suffixes.length ? suffixes : ['']).map(s => newSection(c.id, s)))
    } else {
      const raw = studentImportRow(index, cells)
      if (!raw.number || !raw.name) { notes.push(`${index} 行目：学籍番号または氏名が空欄です`); continue }
      const student = studentImportFields(raw)
      if (raw.grade && !student.grade) notes.push(`${index} 行目：学年「${raw.grade}」は未設定として読み込みます。`)
      data.students.push({ ...newStudent(), ...student })
    }
  }
  return { name, kind, data, notes }
}

export function mergeImport(current: Data, added: Data): Data {
  const next = structuredClone(current)
  const teachers = new Map<string, string>()
  const rooms = new Map<string, string>()
  for (const t of added.teachers) {
    const existing = next.teachers.find(x => t.code && t.code === x.code || normal(t.name) === normal(x.name))
    teachers.set(t.id, existing?.id ?? t.id)
    if (!existing) next.teachers.push(t)
  }
  for (const r of added.rooms) {
    const existing = next.rooms.find(x => x.code === r.code)
    rooms.set(r.id, existing?.id ?? r.id)
    if (!existing) next.rooms.push(r)
  }
  const courses = new Map<string, string>()
  for (const c of added.courses) {
    const existing = next.courses.find(x => c.term === x.term && normal(c.name) === normal(x.name) && c.category === x.category && c.grade === x.grade)
    courses.set(c.id, existing?.id ?? c.id)
    if (!existing) next.courses.push({ ...c, preferredRooms: c.preferredRooms.map(r => rooms.get(r) ?? r) })
  }
  const sections = new Map<string, string>()
  for (const s of added.sections) {
    const courseId = courses.get(s.courseId) ?? s.courseId
    const existing = next.sections.find(x => x.courseId === courseId && x.suffix === s.suffix)
    sections.set(s.id, existing?.id ?? s.id)
    if (!existing) next.sections.push({ ...s, courseId })
  }
  const imported = new Set(added.sections.map(s => s.id))
  for (const s of next.sections) if (imported.has(s.id) && s.pairId) s.pairId = sections.get(s.pairId) ?? s.pairId
  for (const a of added.assignments) {
    const sectionId = sections.get(a.sectionId) ?? a.sectionId
    const teacherId = teachers.get(a.teacherId) ?? a.teacherId
    if (!next.assignments.some(x => x.sectionId === sectionId && x.teacherId === teacherId)) next.assignments.push({ ...a, teacherId, sectionId })
  }
  for (const s of added.students) if (!next.students.some(x => x.number === s.number)) next.students.push(s)
  return next
}
