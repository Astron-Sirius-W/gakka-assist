import ExcelJS from 'exceljs'
import { DAYS, GRADES, TERMS, TERM_NAMES, applies, dayText, gradeLabel, normalizeGrade, periodBlock, roomText,
  rosterDetails, sectionName, teacherIds, teacherText, zemiStudents } from '../shared/model'
import type { Data, Grade, Milestone, StudentFile, Term } from '../shared/model'
import { loads } from '../shared/validator'
import { shiftDate, submissionStatus, zemiBlock, zemiClasses } from '../shared/zemi'
import type { ExportRequest, PhotoMap, Template } from '../shared/io-types'
import { secondSample, templateColumns } from './template-guide'
import { APP_NAME } from '../shared/branding'

const COLORS = { navy: '234357', pale: 'EAF2F8', green: 'CEE9CE', blue: 'D8F3F9', gray: 'E2E4E7', amber: 'FAEAC6' }
const lined = (color = 'CBD5E1') => ({ top: { style: 'thin' as const, color: { argb: color } },
  left: { style: 'thin' as const, color: { argb: color } }, bottom: { style: 'thin' as const, color: { argb: color } },
  right: { style: 'thin' as const, color: { argb: color } } })
function fill(cell: ExcelJS.Cell, color: string) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } }
}
function table(sheet: ExcelJS.Worksheet, headers: string[], widths: number[] = []) {
  sheet.columns = headers.map((_, i) => ({ width: widths[i] ?? 18 }))
  const row = sheet.addRow(headers)
  row.height = 25
  row.eachCell(c => { fill(c, COLORS.navy); c.font = { bold: true, color: { argb: 'FFFFFF' }, name: 'Yu Gothic UI' } })
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}
function print(sheet: ExcelJS.Worksheet, landscape = false) {
  sheet.pageSetup = { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.28, right: 0.28, top: 0.28, bottom: 0.28, header: 0.12, footer: 0.12 } }
}
function cleanName(name: string, used: Set<string>) {
  const base = name.replace(/[\\/?*\[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || '教員'
  let next = base.slice(0, 30)
  for (let index = 2; used.has(next.toLowerCase()); index++) next = base.slice(0, 27) + ' ' + index
  used.add(next.toLowerCase()); return next
}
function timetable(book: ExcelJS.Workbook, name: string, d: Data, term: Term, tid?: string) {
  const sheet = book.addWorksheet(name)
  grid(sheet, d, term, tid)
  return sheet
}
function grid(sheet: ExcelJS.Worksheet, d: Data, term: Term, tid?: string, second = false) {
  const header = sheet.addRow([TERM_NAMES[term], ...DAYS.slice(0, 6).map(day => dayText(day) + '曜')])
  sheet.columns = [{ width: 20 }, ...Array.from({ length: 6 }, () => ({ width: 24 }))]
  header.height = 22
  header.eachCell(c => { fill(c, COLORS.navy); c.font = { bold: true, color: { argb: 'FFFFFF' } } })
  if (!second) sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }]
  for (const p of d.periods.filter(p => p.teaching)) {
    const row = sheet.addRow([`${p.label} ${p.start}–${p.end}`, ...DAYS.slice(0, 6).map(day => d.entries.filter(e =>
      e.term === term && e.day === day && periodBlock(d.periods, e.period, e.length).some(x => x.id === p.id) &&
      (!tid || teacherIds(d, e.sectionId).includes(tid))).map(e =>
       [sectionName(d, e.sectionId), teacherText(d, e.sectionId), roomText(d, e.roomIds)].filter(Boolean).join(' ／ ')).join('\n'))])
    row.height = tid ? 34 : 54
    row.eachCell({ includeEmpty: true }, c => { c.alignment = { vertical: 'middle', wrapText: true }; c.border = lined() })
  }
  print(sheet, true)
}

export async function createExcel(d: Data, request: ExportRequest, year: string, photos: PhotoMap = {}) {
  const book = new ExcelJS.Workbook()
  book.creator = APP_NAME
  if (request.kind === 'annual') {
    timetable(book, '前期_総合時間割', d, 'spring')
    timetable(book, '後期_総合時間割', d, 'fall')
    const flat = book.addWorksheet('年間_科目・教員・教室一覧')
    table(flat, ['学期', '科目・クラス', '対象学年', '曜日', '開始時限', 'コマ数', '教員', '教室', '配置状況'], [12, 32, 12, 10, 12, 10, 34, 23, 12])
    for (const term of TERMS) for (const s of d.sections) {
      const c = d.courses.find(c => c.id === s.courseId)
      if (!c || !applies(c, term)) continue
      const day = d.entries.find(e => e.term === term && e.sectionId === s.id)
      flat.addRow([TERM_NAMES[term], sectionName(d, s.id), c.grade ?? '共通', day && dayText(day.day),
        day?.period, c.length, teacherText(d, s.id), day && roomText(d, day.roomIds),
        c.inactive || s.inactive ? '非開講' : day ? '配置済' : '未配置'])
    }
    const teacher = book.addWorksheet('教員別_年間担当コマ集計')
    table(teacher, ['教員', '職名', '規定コマ', '前期', '後期', '年間合計'], [26, 16, 14, 14, 14, 14])
    d.teachers.forEach(t => {
      const load = loads(d, t.id)
      teacher.addRow([t.name, t.role, t.quota, load.spring, load.fall, load.spring + load.fall])
    })
  } else if (request.kind === 'teacher-xlsx') {
    if (!d.teachers.length) throw new Error('出力する教員を登録してください。')
    const used = new Set<string>()
    for (const teacher of d.teachers) {
      const sheet = timetable(book, cleanName(teacher.name, used), d, 'spring', teacher.id)
      sheet.addRow([])
      grid(sheet, d, 'fall', teacher.id, true)
      sheet.pageSetup.fitToHeight = 1
    }
  } else if (request.kind === 'matrix') {
    const cs = d.sections.filter(s => d.courses.some(c => c.id === s.courseId && applies(c, request.term)))
    const categories = [...new Set(d.courses.filter(c => applies(c, request.term)).map(c => c.category))]
    const used = new Set<string>()
    for (const category of categories.length ? categories : ['コマ配分表']) {
      const list = cs.filter(s => d.courses.some(c => c.id === s.courseId && c.category === category))
      const sheet = book.addWorksheet(cleanName(category, used))
      table(sheet, ['教員', '規定', '前期', '後期', ...list.map(s => sectionName(d, s.id))], [22, 10, 10, 10])
      sheet.views = [{ state: 'frozen', xSplit: 4, ySplit: 2 }]
      sheet.addRow(['定数', '', '', '', ...list.map(s => s.teacherCount ?? d.courses.find(c => c.id === s.courseId)?.teacherCount ?? '')])
      for (const t of d.teachers) {
        const load = loads(d, t.id)
        sheet.addRow([t.name, t.quota, load.spring, load.fall,
          ...list.map(s => d.assignments.find(a => a.sectionId === s.id && a.teacherId === t.id)?.role ?? '')])
      }
    }
  } else if (request.kind === 'template') {
    writeTemplate(book, request.template)
  } else if (request.kind === 'attendance-xlsx') {
    const { name, students } = rosterDetails(d, request.target)
    if (!students.length) throw new Error('出力する学生を登録してください。')
    const sheet = book.addWorksheet('写真付き出欠表')
    print(sheet)
    sheet.mergeCells(1, 1, 1, request.template === 1 ? 4 : 19)
    sheet.getCell('A1').value = name + (request.template === 1 ? '　特別行事 出欠票' : '　出席簿（全 15 回）')
    sheet.getCell('A1').font = { bold: true, size: 16 }
    sheet.getRow(1).height = 25
    if (request.template === 1) {
      sheet.columns = [{ width: 12 }, { width: 36 }, { width: 12 }, { width: 36 }]
      sheet.getCell('A2').value = '日付：　　　/　　　'
      sheet.getRow(2).height = 20
      for (const [i, s] of students.entries()) {
        const row = 3 + Math.floor(i / 2); const col = (i % 2) * 2 + 1
        sheet.getRow(row).height = 85
        sheet.getCell(row, col + 1).value = `${s.number}　${s.name}\n□ 出席　□ 遅刻　□ 欠席　□ 公欠\n備考 __________________________`
        sheet.getCell(row, col + 1).alignment = { vertical: 'middle', wrapText: true }
        for (const c of [col, col + 1]) sheet.getCell(row, c).border = lined()
        putPhoto(book, sheet, photos[s.id], col, row, 54, 72)
        if ((i + 1) % 16 === 0 && i < students.length - 1) sheet.getRow(row).addPageBreak()
      }
      sheet.pageSetup.printTitlesRow = '1:2'
    } else {
      sheet.columns = [{ width: 4.8 }, { width: 10 }, { width: 17 }, ...Array.from({ length: 15 }, () => ({ width: 4.1 })), { width: 12 }]
      sheet.getCell('C2').value = '日付'
      const header = sheet.getRow(3)
      header.values = ['写真', '学籍番号', '氏名', ...Array.from({ length: 15 }, (_, i) => i + 1), '計/備考']
      header.eachCell(c => { fill(c, COLORS.pale); c.border = lined() })
      for (let c = 4; c <= 18; c++) sheet.getCell(2, c).border = lined()
      for (const [i, s] of students.entries()) {
        const row = sheet.getRow(4 + i); row.height = 30
        row.getCell(2).value = s.number; row.getCell(3).value = s.name
        for (let c = 1; c <= 19; c++) {
          row.getCell(c).border = lined(); row.getCell(c).alignment = { vertical: 'middle', wrapText: true }
        }
        putPhoto(book, sheet, photos[s.id], 1, row.number, 24, 32)
        if ((i + 1) % 22 === 0 && i < students.length - 1) row.addPageBreak()
      }
      sheet.pageSetup.printTitlesRow = '1:3'
    }
  } else if (request.kind === 'zemi-xlsx') {
    let sheet: ExcelJS.Worksheet | undefined
    const periods = d.periods
    for (let date = request.start; date <= request.end; date = shiftDate(date, 1)) {
      if (!sheet || date.endsWith('-01')) {
        sheet = book.addWorksheet(date.slice(0, 7) + '_個別指導')
        table(sheet, ['日付', '曜日', '備考', ...periods.map(p => p.label + '\n' + p.start + '–' + p.end)], [13, 7, 25])
        sheet.getRow(1).height = 36
        sheet.getRow(1).alignment = { wrapText: true, vertical: 'middle' }
        print(sheet, true)
      }
      const dow = DAYS[(new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7]
      const override = d.overrides.find(x => x.groupId === request.groupId && x.date === date)
      const row = sheet.addRow([date, dayText(dow), override?.remark || (override?.holiday ? '休講' : '')])
      row.height = 31
      for (let col = 1; col <= periods.length + 3; col++) {
        const cell = row.getCell(col)
        cell.border = lined()
        cell.alignment = { wrapText: true, vertical: 'middle', horizontal: col > 3 ? 'center' : 'left' }
        if (override?.holiday || (dow === 'sat' || dow === 'sun') && col > 3) fill(cell, COLORS.gray)
      }
      const classes = zemiClasses(d, request.groupId, request.term, date)
      const appointments = override?.holiday ? [] : d.zemi.filter(e => e.groupId === request.groupId && e.date === date)
      const spans = [
        ...classes.map(e => ({ block: periodBlock(periods, e.period, e.length), label: e.title + '\n授業担当', color: COLORS.green })),
        ...appointments.map(e => ({ block: zemiBlock(d, e), label: e.label || d.students.filter(s => e.studentIds.includes(s.id)).map(s => s.name).join('・'),
          color: e.type === 'student' ? COLORS.blue : COLORS.gray })),
      ]
      const used = new Set<number>()
      for (const span of spans) {
        const cols = span.block.map(p => periods.indexOf(p) + 4)
        if (!cols.length) continue
        const start = cols[0]
        if (cols.some(c => used.has(c))) {
          const occupied = cols.find(c => used.has(c))!
          const c = sheet.getCell(row.number, occupied)
          const target = c.isMerged ? c.master : c
          target.value = [target.text, span.label].filter(Boolean).join('\n')
          continue
        }
        if (cols.length > 1) sheet.mergeCells(row.number, start, row.number, cols[cols.length - 1])
        row.getCell(start).value = span.label
        fill(row.getCell(start), span.color)
        cols.forEach(c => used.add(c))
      }
    }
  } else if (request.kind === 'timeline') {
    writeTimeline(book, d, year, request.groupId)
  } else throw new Error('Excel 出力の種類を確認してください。')
  return book
}

function writeTemplate(book: ExcelJS.Workbook, kind: Template) {
  const columns = templateColumns[kind]
  const headers = columns.map(([name]) => name)
  const sheet = book.addWorksheet(kind)
  table(sheet, headers, columns.map(([, width]) => width))
  if (kind === 'students' || kind === 'teachers') sheet.getColumn(1).numFmt = '@'
  const { dataValidations } = sheet as ExcelJS.Worksheet & {
    dataValidations: { add(range: string, validation: ExcelJS.DataValidation): void }
  }
  columns.forEach(([name, , required, format, example, note, choices], i) => {
    const cell = sheet.getCell(1, i + 1)
    cell.note = `${name}（${required ? '必須' : '任意'}）\n${format}\n例：${example}\n${note}`
    if (choices) {
      const letter = sheet.getColumn(i + 1).letter
      dataValidations.add(`${letter}2:${letter}5001`, {
        type: 'list', allowBlank: true, showErrorMessage: false, formulae: ['"' + choices.join(',') + '"'],
      })
    }
  })

  const guide = book.addWorksheet('記入ガイド')
  table(guide, ['列名', '必須／任意', '記入形式・許可値', '具体例', '補足'], [22, 13, 38, 21, 55])
  for (const [name, , required, format, example, note] of columns) {
    const row = guide.addRow([name, required ? '必須' : '任意', format, example, note])
    row.height = format.includes('\n') ? 56 : 34
    row.eachCell(cell => { cell.alignment = { vertical: 'middle', wrapText: true }; cell.border = lined() })
  }
  guide.addRow([])
  const label = guide.addRow(['架空の記入サンプル（入力シートには含まれません）'])
  guide.mergeCells(label.number, 1, label.number, Math.max(5, columns.length))
  label.height = 23
  label.getCell(1).font = { bold: true, color: { argb: COLORS.navy } }
  guide.addRow(headers).eachCell(cell => { fill(cell, COLORS.pale); cell.font = { bold: true } })
  columns.forEach(([, width], i) => { if (i >= 5) guide.getColumn(i + 1).width = width })
  guide.addRow(columns.map(column => column[4]))
  guide.addRow(secondSample[kind])
}

const statusLabel = { pending: '未提出', submitted: '提出済', reviewed: '確認済' }
const statusMark = { pending: '—', submitted: '◯', reviewed: '◎' }

function writeTimeline(book: ExcelJS.Workbook, d: Data, year: string, groupId?: string) {
  const all = groupId === undefined
  const groups = all ? d.groups : d.groups.filter(g => g.id === groupId)
  if (!all && !groups.length) throw new Error('対象の研究室が見つかりません。')
  const byItem = new Map<string, { label: string; milestones: Map<string, Milestone> }>()
  for (const group of groups) {
    const occurrences = new Map<string, number>()
    const items = d.milestones.filter(m => m.groupId === group.id).sort((a, b) => a.order - b.order)
    for (const item of items) {
      const label = item.label.normalize('NFKC').trim()
      const count = (occurrences.get(label) ?? 0) + 1
      occurrences.set(label, count)
      const key = JSON.stringify([label, count])
      const column = byItem.get(key) ?? { label: count === 1 ? item.label : `${item.label}（${count}）`, milestones: new Map() }
      column.milestones.set(group.id, item)
      byItem.set(key, column)
    }
  }
  const columns = [...byItem.values()]
  const sheet = book.addWorksheet('提出状況一覧')
  const details = book.addWorksheet('ファイル詳細')
  table(details, ['研究室', '学籍番号', '氏名', '提出項目', '状態', 'ファイル名', '指導メモ', '更新日時'], [22, 15, 23, 22, 12, 35, 45, 26])
  details.getColumn(7).alignment = { vertical: 'middle', wrapText: true }
  const fixedHeaders = [...(all ? ['担当教員・研究室'] : []), '学年', '学籍番号', '氏名']
  const headers = [...fixedHeaders, ...columns.map(c => c.label), '提出数', '最新メモ']
  sheet.columns = [...(all ? [26] : []), 9, 14, 19, ...columns.map(() => 16), 12, 31].map(width => ({ width }))
  const date = new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const title = sheet.addRow([`${year} 研究ファイル提出状況一覧（${all ? '全研究室' : groups[0].name}）`])
  sheet.mergeCells(1, 1, 1, headers.length - 1)
  title.getCell(headers.length).value = '出力日 ' + date
  title.getCell(headers.length).alignment = { horizontal: 'right', vertical: 'middle' }
  title.getCell(1).font = { size: 16, bold: true, color: { argb: COLORS.navy } }
  title.height = 29

  const dues = columns.map(column => {
    const dates = new Set([...column.milestones.values()].map(m => m.due.trim()))
    if (dates.size <= 1) return [...dates][0] ?? ''
    return groups.flatMap(g => {
      const due = column.milestones.get(g.id)?.due.trim()
      return due ? [`${g.name}：${due}`] : []
    }).join('\n')
  })
  const dueRow = sheet.addRow([...fixedHeaders.map(() => ''), ...dues, '', ''])
  const dueLines = (due: string) => due.split('\n').reduce((lines, text) => {
    const width = Array.from(text, c => c.charCodeAt(0) > 255 ? 2 : 1).reduce((sum, n) => sum + n, 0)
    return lines + Math.max(1, Math.ceil(width / 15))
  }, 0)
  dueRow.height = Math.min(250, 16 * Math.max(1, ...dues.map(dueLines)))
  dueRow.eachCell(cell => { fill(cell, COLORS.pale); cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true } })
  const heading = sheet.addRow(headers)
  heading.height = 30
  heading.eachCell(cell => {
    fill(cell, COLORS.navy); cell.font = { color: { argb: 'FFFFFF' }, bold: true }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
  sheet.views = [{ state: 'frozen', xSplit: fixedHeaders.length, ySplit: 3 }]
  print(sheet, true)
  sheet.pageSetup.printTitlesRow = '1:3'

  const totals = columns.map(() => ({ submitted: 0, eligible: 0 }))
  const counts = new Map<Grade, number>()
  const filesByStudent = new Map<string, Map<string, StudentFile[]>>()
  for (const file of d.files) {
    const byMilestone = filesByStudent.get(file.studentId) ?? new Map<string, StudentFile[]>()
    const files = byMilestone.get(file.milestoneId) ?? []
    files.push(file)
    byMilestone.set(file.milestoneId, files)
    filesByStudent.set(file.studentId, byMilestone)
  }
  let totalStudents = 0
  for (const group of groups) {
    const teacher = d.teachers.find(t => t.id === group.teacherId)
    const students = zemiStudents(d, group.id).sort((a, b) => GRADES.indexOf(normalizeGrade(b.grade)) - GRADES.indexOf(normalizeGrade(a.grade)))
    for (const student of students) {
      const grade = normalizeGrade(student.grade)
      const row = sheet.addRow([...(all ? [[teacher?.name, group.name].filter(Boolean).join(' ／ ')] : []),
        gradeLabel(grade), student.number, student.name])
      const registered: StudentFile[] = []
      let submitted = 0, eligible = 0
      for (const [i, column] of columns.entries()) {
        const item = column.milestones.get(group.id)
        if (!item) continue
        const files = filesByStudent.get(student.id)?.get(item.id) ?? []
        const status = submissionStatus(files)
        const cell = row.getCell(fixedHeaders.length + i + 1)
        cell.value = statusMark[status]
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
        if (status === 'pending') cell.font = { color: { argb: '94A3B8' } }
        else {
          fill(cell, status === 'reviewed' ? COLORS.green : COLORS.blue)
          totals[i].submitted++; submitted++
        }
        totals[i].eligible++; eligible++
        registered.push(...files)
        for (const file of files) {
          const name = file.path.split(/[\\/]/).pop() || file.name
          details.addRow([group.name, student.number, student.name, item.label, statusLabel[file.status], name, file.memo, file.updated])
        }
      }
      registered.sort((a, b) => b.updated.localeCompare(a.updated))
      const note = registered.find(f => f.memo.trim())?.memo || registered[0]?.name || ''
      const memo = note.trim().replace(/\s+/g, ' ')
      row.getCell(headers.length - 1).value = `${submitted} / ${eligible}`
      row.getCell(headers.length).value = memo.length > 100 ? memo.slice(0, 100) + '…' : memo
      row.getCell(headers.length).alignment = { vertical: 'middle', wrapText: true }
      row.height = memo.length > 28 ? 35 : 20
      row.eachCell({ includeEmpty: true }, cell => { cell.border = lined() })
      counts.set(grade, (counts.get(grade) ?? 0) + 1)
      totalStudents++
    }
  }
  const grades = [...GRADES].reverse().filter(g => counts.has(g)).map(g => `${g ? gradeLabel(g) : '未設定'} ${counts.get(g)} 名`)
  const summary = sheet.addRow([`合計 ${totalStudents} 名${grades.length ? '\n' + grades.join('　') : ''}`,
    ...fixedHeaders.slice(1).map(() => ''), ...totals.map(t => `${t.submitted} / ${t.eligible}`),
    `${totals.reduce((sum, t) => sum + t.submitted, 0)} / ${totals.reduce((sum, t) => sum + t.eligible, 0)}`, ''])
  sheet.mergeCells(summary.number, 1, summary.number, fixedHeaders.length)
  summary.height = grades.length > 4 ? 48 : 34
  summary.eachCell({ includeEmpty: true }, cell => {
    fill(cell, COLORS.pale); cell.font = { bold: true, color: { argb: COLORS.navy } }
    cell.alignment = { horizontal: cell.col === '1' ? 'left' : 'center', vertical: 'middle', wrapText: true }
  })
}

function putPhoto(book: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, photo: string | undefined, col: number, row: number, width: number, height: number) {
  if (!photo) { sheet.getCell(row, col).value = '—'; return }
  const image = book.addImage({ base64: photo, extension: 'jpeg' })
  sheet.addImage(image, { tl: { col: col - 1 + 0.1, row: row - 1 + 0.06 }, ext: { width, height }, editAs: 'oneCell' })
}
