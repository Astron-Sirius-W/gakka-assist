import { newRosterStudent, newStudent, normalizeGrade } from './model'
import type { Data, Grade, RosterTarget } from './model'

export const studentNumberKey = (text: string) => text.normalize('NFKC').trim().toLowerCase()
export const studentNameKey = (text: string) => studentNumberKey(text).replace(/[\s_.・-]+/gu, '')

type Row = { line: number; cells: string[]; invalid: boolean }
export const STUDENT_HEADERS = ['学籍番号', '氏名', 'フリガナ', '学年', 'タグ', '写真ファイル名', '面談コマ'] as const
const fields = ['number', 'name', 'furigana', 'grade', 'tags', 'photoFilename', 'length'] as const
type StudentField = typeof fields[number]
export type StudentImportRow = Record<StudentField, string> & { line: number; invalid?: boolean }
export type PastedStudent = ReturnType<typeof studentImportFields> & { line: number; rawGrade: string;
  status: 'new' | 'registered' | 'duplicate' | 'invalid' | 'invalid-grade' }

function separator(text: string) {
  let quoted = false
  let comma = false
  for (const c of text) {
    if (c === '"') quoted = !quoted
    if (quoted) continue
    if (c === '\t') return '\t'
    if (c === ',') comma = true
    if (c === '\n' && comma) return ','
  }
  return ','
}

function readRows(input: string): Row[] {
  const text = input.replace(/^\uFEFF/u, '').replace(/\r\n?|\n/gu, '\n')
  const delimiter = separator(text)
  const rows: Row[] = []
  let fields: string[] = []
  let field = ''
  let quoted = false
  let closed = false
  let invalid = false
  let line = 1, start = 1
  function nextCell() { fields.push(field.trim()); field = ''; closed = false }
  function nextRow() {
    nextCell()
    while (fields.length > STUDENT_HEADERS.length && !fields.at(-1)) fields.pop()
    if (fields.some(Boolean) || invalid) rows.push({ line: start, cells: fields, invalid })
    fields = []; invalid = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') { quoted = false; closed = true }
      else { field += c; if (c === '\n') line++ }
    } else if (c === delimiter) nextCell()
    else if (c === '\n') { nextRow(); line++; start = line }
    else if (c === '"' && !field.trim() && !closed) { quoted = true; field = '' }
    else if (!closed) field += c
    else if (!/\s/u.test(c)) invalid = true
  }
  invalid ||= quoted
  nextRow()
  return rows
}

const idHeaders = ['学籍番号', '学籍no', '学生番号', '学番', 'studentid', 'studentnumber', 'id']
const nameHeaders = ['氏名', '名前', '学生氏名', '氏名(漢字)', 'name', 'studentname']
const gradeHeaders = ['学年', '在籍学年', 'grade', 'year']
const aliases = [
  idHeaders, nameHeaders, ['フリガナ', 'ふりがな', '読み仮名', 'furigana', 'kana'], gradeHeaders, ['タグ', 'tag', 'tags'],
  ['写真ファイル名', '写真ファイル', 'photofilename', 'photo'], ['面談コマ', '面談コマ数', 'meetinglength'],
]
const headerFields = new Map(aliases.flatMap((names, i) => names.map(name => [studentNameKey(name), fields[i]] as const)))

export function studentImportRow(line: number, cells: string[], columns: (StudentField | undefined)[] = [...fields]): StudentImportRow {
  const row: StudentImportRow = { line, number: '', name: '', furigana: '', grade: '', tags: '', photoFilename: '', length: '' }
  columns.forEach((field, index) => { if (field) row[field] = cells[index] ?? '' })
  return row
}

export function studentImportFields(row: StudentImportRow, defaultGrade: Grade = '') {
  return {
    number: row.number, name: row.name, furigana: row.furigana,
    grade: row.grade ? normalizeGrade(row.grade) : defaultGrade,
    tags: row.tags.split(/[,、，]/u).map(tag => tag.trim()).filter(Boolean),
    photoFilename: row.photoFilename, length: row.length.normalize('NFKC') === '2' ? 2 : 1,
  }
}

export function previewRosterPaste(input: string, existing: { number: string }[], defaultGrade: Grade = ''): PastedStudent[] {
  if (input.length > 200_000) throw new Error('貼り付ける内容を 200,000 文字以内に分けてください。')
  const rows = readRows(input)
  const headings = rows[0]?.cells.map(studentNameKey) ?? []
  const columns = headings.map(header => headerFields.get(header))
  const mappedHeadings = columns.filter(Boolean)
  const header = columns.includes('number') && columns.includes('name')
  if (!header && mappedHeadings.length >= 2) throw new Error('列見出しには学籍番号と氏名が必要です。')
  if (header) {
    if (rows[0].invalid || headings.length > fields.length || headings.some((heading, i) => heading && !columns[i])) {
      throw new Error('列見出しは students.xlsx の列名を使用してください。')
    }
    if (new Set(mappedHeadings).size < mappedHeadings.length) throw new Error('同じ列見出しが複数あります。')
  }
  if (rows.length - Number(header) > 1_000) throw new Error('一度に貼り付けられるのは 1,000 名までです。')
  const inputRows = (header ? rows.slice(1) : rows).map(({ line, cells, invalid }) => {
    const mapped = header ? columns : cells.length === 3 && !!normalizeGrade(cells[2]) ? ['number', 'name', 'grade'] as const : fields
    const row = studentImportRow(line, cells, [...mapped])
    row.invalid = invalid || cells.length < 2 || cells.length > fields.length || cells.some((cell, i) => !!cell && !mapped[i])
    return row
  })
  return previewRosterRows(inputRows, existing, defaultGrade)
}

export function previewRosterRows(rows: StudentImportRow[], existing: { number: string }[], defaultGrade: Grade = ''): PastedStudent[] {
  const registered = new Set(existing.map(s => studentNumberKey(s.number)))
  const added = new Map<string, PastedStudent>()
  return rows.map(input => {
    const { number, name, grade, ...rest } = studentImportFields(input, defaultGrade)
    const key = studentNumberKey(number)
    const row: PastedStudent = { line: input.line, number, name, grade, ...rest, rawGrade: input.grade, status: 'new' }
    if (input.invalid || !key || !name || /[\r\n\t]/u.test(number) || number.length > 80 || name.length > 120) row.status = 'invalid'
    else if (input.grade && !grade) row.status = 'invalid-grade'
    else if (registered.has(key)) row.status = 'registered'
    else if (added.has(key)) {
      const first = added.get(key)!
      if (studentNameKey(first.name) !== studentNameKey(name) || first.grade !== grade || first.furigana !== row.furigana ||
          first.photoFilename !== row.photoFilename || first.length !== row.length || first.tags.join('\0') !== row.tags.join('\0')) first.status = 'duplicate'
      row.status = 'duplicate'
    } else added.set(key, row)
    return row
  })
}

export function existingRosterStudents(data: Data, target: RosterTarget) {
  return target.kind === 'zemi' ? data.students : data.rosterStudents.filter(s => s.rosterId === target.id)
}

export function addRosterStudents(data: Data, target: RosterTarget, rows: PastedStudent[]) {
  const targets = target.kind === 'zemi' ? data.groups : data.attendanceRosters
  if (!targets.some(record => record.id === target.id)) throw new Error('取り込み先の名簿が見つかりません。')
  const registered = new Set(existingRosterStudents(data, target).map(s => studentNumberKey(s.number)))
  let count = 0
  for (const { number, name, grade, furigana, tags, photoFilename, length, status } of rows) {
    const key = studentNumberKey(number)
    if (status !== 'new' || registered.has(key)) continue
    const person = { number, name, grade, furigana, tags, photoFilename }
    if (target.kind === 'zemi') data.students.push({ ...newStudent(target.id), ...person, length })
    else data.rosterStudents.push({ ...newRosterStudent(target.id), ...person })
    registered.add(key); count++
  }
  return count
}
