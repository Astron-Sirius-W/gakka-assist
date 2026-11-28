import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import ExcelJS from 'exceljs'
import { createExcel } from '../src/main/excel'
import { importBook } from '../src/main/import'
import type { Template } from '../src/shared/io-types'
import { blank, newStudent, newTeacher } from '../src/shared/model'
import type { StudentFile } from '../src/shared/model'

const year = '2026年度'
const row = (sheet: ExcelJS.Worksheet, number: number) => (sheet.getRow(number).values as ExcelJS.CellValue[]).slice(1)

test('timeline exports a printable student matrix and only registered file details for one or all groups', async () => {
  const d = blank()
  d.teachers.push({ ...newTeacher(), name: '架空教員' })
  d.groups.push({ id: 'a', name: '架空研究室A', photoDir: '', teacherId: d.teachers[0].id },
    { id: 'b', name: '架空研究室B', photoDir: '', teacherId: '' })
  d.students = [
    { ...newStudent('a'), id: 's1', number: '0009', name: '架空 一', grade: 'B4' },
    { ...newStudent('a'), id: 's2', number: '0002', name: '架空 二', grade: '4' },
    { ...newStudent('a'), id: 's3', number: '0001', name: '架空 三', grade: 'M2' },
    { ...newStudent('b'), id: 's4', number: '0003', name: '架空 四', grade: 'M1' },
    { ...newStudent('a'), id: 'archive', number: '0100', name: '架空 卒業', archived: true },
  ]
  d.milestones = [
    { id: 'a2', groupId: 'a', order: 1, label: '最終稿', due: '' },
    { id: 'a1', groupId: 'a', order: 0, label: '計画書', due: '2026-04-01' },
    { id: 'b1', groupId: 'b', order: 0, label: '計画書', due: '2026-04-15' },
    { id: 'b2', groupId: 'b', order: 1, label: '試作品', due: '2026-05-01' },
  ]
  function file(studentId: string, milestoneId: string, status: StudentFile['status'], name: string, index: number, memo = '') {
    d.files.push({ id: name, studentId, milestoneId, status, path: '/fictional/' + name + '.docx',
      name, memo, updated: `2026-04-0${index}T10:00:00.000Z` })
  }
  file('s1', 'a1', 'submitted', '計画初稿', 1)
  file('s1', 'a1', 'reviewed', '計画確認済', 2, '添削済み')
  file('s1', 'a2', 'pending', '最終下書き', 3)
  file('s2', 'a2', 'submitted', '最終稿', 4, '受領')
  file('s4', 'b1', 'reviewed', '計画書B', 5, '確認済み')
  file('archive', 'a1', 'submitted', '卒業生のファイル', 6)
  file('s1', 'a1', 'submitted', '再提出', 7, '後日確認')

  const load = async (groupId?: string) => {
    const book = await createExcel(d, { kind: 'timeline', groupId }, year)
    const result = new ExcelJS.Workbook()
    await result.xlsx.load(await book.xlsx.writeBuffer())
    assert.deepEqual(result.worksheets.map(s => s.name), ['提出状況一覧', 'ファイル詳細'])
    return result.worksheets
  }
  const [sheet, detail] = await load('a')
  assert.match(sheet.getCell('A1').text, /2026年度.*架空研究室A/)
  assert.match(sheet.getCell('G1').text, /^出力日 \d{4}\/\d{2}\/\d{2}$/)
  assert.equal(sheet.getCell('D2').text, '2026-04-01')
  assert.equal(sheet.getCell('E2').text, '')
  assert.deepEqual(row(sheet, 3), ['学年', '学籍番号', '氏名', '計画書', '最終稿', '提出数', '最新メモ'])
  assert.deepEqual(row(sheet, 4), ['M2', '0001', '架空 三', '—', '—', '0 / 2', ''])
  assert.deepEqual(row(sheet, 5), ['4年', '0002', '架空 二', '—', '◯', '1 / 2', '受領'])
  assert.deepEqual(row(sheet, 6), ['4年', '0009', '架空 一', '◎', '—', '1 / 2', '後日確認'])
  assert.match(sheet.getCell('A7').text, /合計 3 名\nM2 1 名.*4年 2 名/)
  assert.equal(sheet.getCell('D7').text, '1 / 3')
  assert.equal(sheet.getCell('E7').text, '1 / 3')
  assert.equal(sheet.getCell('F7').text, '2 / 6')
  assert.deepEqual([sheet.pageSetup.orientation, sheet.pageSetup.paperSize, sheet.pageSetup.fitToWidth, sheet.pageSetup.fitToHeight],
    ['landscape', 9, 1, 0])
  assert.equal(sheet.views[0].state, 'frozen')
  if (sheet.views[0].state === 'frozen') assert.deepEqual([sheet.views[0].xSplit, sheet.views[0].ySplit], [3, 3])
  assert.notDeepEqual(sheet.getCell('D6').fill, sheet.getCell('E5').fill)
  assert.equal(sheet.getCell('E6').font.color?.argb, '94A3B8')
  assert.equal(detail.rowCount, 6)
  assert.deepEqual(row(detail, 1), ['研究室', '学籍番号', '氏名', '提出項目', '状態', 'ファイル名', '指導メモ', '更新日時'])
  assert.equal(detail.getCell('F2').text, '最終稿.docx')
  assert.equal(detail.getCell('E6').text, '未提出')

  const [all, allDetails] = await load()
  assert.match(all.getCell('A1').text, /全研究室/)
  assert.equal(all.getCell('E2').text, '架空研究室A：2026-04-01\n架空研究室B：2026-04-15')
  assert.deepEqual(row(all, 3), ['担当教員・研究室', '学年', '学籍番号', '氏名', '計画書', '最終稿', '試作品', '提出数', '最新メモ'])
  assert.equal(all.getCell('A4').text, '架空教員 ／ 架空研究室A')
  assert.equal(all.getCell('A7').text, '架空研究室B')
  assert.deepEqual([all.getCell('E7').text, all.getCell('F7').text, all.getCell('G7').text, all.getCell('H7').text], ['◎', '', '—', '1 / 2'])
  assert.deepEqual(row(all, 8).slice(4, 8), ['2 / 4', '1 / 3', '0 / 1', '3 / 8'])
  assert.equal(allDetails.rowCount, 7)
  assert.equal(allDetails.getCell('A7').text, '架空研究室B')
})

test('templates round-trip with comments, validation lists, instructions, and permissive boolean import', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'gakka-excel-test-'))
  try {
    const trueWords = ['1', 'ＴＲＵＥ', 'Ｙ', 'YeS', '○', '◯', '〇', 'はい', '有', 'あり', '必修', '常勤']
    const falseWords = ['０', 'ＦＡＬＳＥ', 'Ｎ', 'nO', '×', '✕', 'いいえ', '無', 'なし', '']
    const cases = [...trueWords, ...falseWords, '不明']
    const expected = cases.map((_, i) => i < trueWords.length)
    const dropdowns: Record<Template, Record<string, string>> = {
      teachers: { E: '"○,×"', G: '"○,×"', H: '"1,2,3,4,5,6"' },
      courses: { B: '"前期,後期,通年"', E: '"1,2"', H: '"○,×"' },
      students: { D: '"1,2,3,4,M1,M2,D"', G: '"1,2"' },
    }
    for (const kind of ['teachers', 'courses', 'students'] as const) {
      const book = await createExcel(blank(), { kind: 'template', template: kind }, year)
      const [data, guide] = book.worksheets
      assert.equal(data.rowCount, 1)
      if (kind === 'teachers') cases.forEach((word, i) => data.addRow([`T${i}`, `架空教員 ${i}`, '', '', word, 2, word, '6']))
      if (kind === 'courses') cases.forEach((word, i) => data.addRow([`架空科目 ${i}`, '通年', '', 1, 2, 1, 1, word, 'A,B']))
      if (kind === 'students') data.addRow(['0042', '架空学生', '', 'Ｍ１', '', '', '2'])
      const path = join(scratch, kind + '.xlsx')
      await book.xlsx.writeFile(path)
      const reopened = new ExcelJS.Workbook()
      await reopened.xlsx.readFile(path)
      assert.deepEqual(reopened.worksheets.map(s => s.name), [kind, '記入ガイド'])
      const [input, help] = reopened.worksheets
      for (const [column, formula] of Object.entries(dropdowns[kind])) {
        for (const index of [2, 5001]) {
          const validation = input.getCell(column + index).dataValidation
          assert.equal(validation.type, 'list')
          assert.deepEqual(validation.formulae, [formula])
          assert.equal(validation.showErrorMessage ?? false, false)
        }
      }
      assert.ok(row(input, 1).every((_, i) => !!input.getCell(1, i + 1).note))
      assert.deepEqual(row(help, 1), ['列名', '必須／任意', '記入形式・許可値', '具体例', '補足'])
      assert.equal(help.rowCount, guide.rowCount)
      assert.ok(help.getCell(help.rowCount, 1).text)
      assert.ok(help.getCell(help.rowCount - 1, 1).text)
      const imported = await importBook(path, kind)
      if (kind === 'teachers') {
        assert.deepEqual(imported.data.teachers.map(t => t.fullTime), expected)
        assert.deepEqual(imported.data.teachers.map(t => t.enforceSpan), expected)
        assert.deepEqual(imported.notes, [`${cases.length + 1} 行目：常勤「不明」を解釈できませんでした。`,
          `${cases.length + 1} 行目：7.5H制限「不明」を解釈できませんでした。`])
      } else if (kind === 'courses') {
        assert.deepEqual(imported.data.courses.map(c => c.required), expected)
        assert.deepEqual(imported.notes, [`${cases.length + 1} 行目：必修「不明」を解釈できませんでした。`])
        assert.equal(imported.data.sections.length, cases.length * 2)
      } else {
        assert.deepEqual(imported.data.students.map(s => [s.number, s.grade, s.length]), [['0042', 'M1', 2]])
      }
    }
  } finally { await rm(scratch, { recursive: true, force: true }) }
})
