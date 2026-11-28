import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assignPhotos } from '../src/shared/photo-matching'
import { blank, gradeLabel, inherit, newRosterStudent, newStudent, normalizeGrade } from '../src/shared/model'
import { addRosterStudents, existingRosterStudents, previewRosterPaste, STUDENT_HEADERS } from '../src/shared/roster-paste'

const person = (id: string, number: string, name: string, photoFilename = '') => ({ id, number, name, photoFilename })

test('pasted Excel cells preserve leading zeroes and flag duplicate, registered, and incomplete records', () => {
  const source = '\uFEFF学籍番号\t氏名\r\n\r\n001\t鈴木 花子\r\n\t欠番\r\n００１\t鈴木花子\r\nA02\t架空 学生\r\nA03\t架空 予定\t\r\n'
  const rows = previewRosterPaste(source, [{ number: 'a02' }])
  assert.deepEqual(rows.map(r => [r.line, r.number, r.status]), [
    [3, '001', 'new'], [4, '', 'invalid'], [5, '００１', 'duplicate'], [6, 'A02', 'registered'], [7, 'A03', 'new'],
  ])
})

test('CSV accepts quotes, commas, reversed headers and marks ambiguous numbers before applying', () => {
  const rows = previewRosterPaste('氏名,学籍番号\r\n"架空, ""太郎""",001\r\n架空 次郎,002\r\n架空 三郎,002\r\n壊れた行\r\n', [])
  assert.equal(rows[0].name, '架空, "太郎"')
  assert.deepEqual(rows.map(r => r.status), ['new', 'duplicate', 'duplicate', 'invalid'])
})

test('grade normalization, reordered paste headers and explicit defaults', () => {
  const rows = previewRosterPaste('学年,氏名,学籍番号\nＢ２,架空学生,003\n修士１年,架空学生,004\n,架空学生,005\n卒業,架空学生,006', [], 'M2')
  assert.deepEqual(rows.map(({ grade, status }) => [grade, status]), [
    ['2', 'new'], ['M1', 'new'], ['M2', 'new'], ['', 'invalid-grade'],
  ])
  assert.equal(previewRosterPaste('007\t架空学生', [])[0].grade, '')
  assert.equal(previewRosterPaste('008\t架空学生\td3', [])[0].grade, 'D')
  assert.equal(normalizeGrade(' １ 年生 '), '1')
  assert.equal(gradeLabel('B4'), '4年')
  assert.equal(gradeLabel(''), '—')
})

test('copies two through seven columns using the template order and supports the two three-column forms', () => {
  const base = ['0042', '架空学生', 'カクウ ガクセイ', 'Ｂ３', '制作,映像', 'image.jpg', '２']
  for (let width = 2; width <= 7; width++) {
    const rows = previewRosterPaste(base.slice(0, width).join('\t'), [])
    assert.deepEqual(rows.map(({ number, name, furigana, grade, tags, photoFilename, length, status }) =>
      [number, name, furigana, grade, tags, photoFilename, length, status]), [
      ['0042', '架空学生', width >= 3 ? base[2] : '', width >= 4 ? '3' : '', width >= 5 ? ['制作', '映像'] : [],
        width >= 6 ? 'image.jpg' : '', width === 7 ? 2 : 1, 'new'],
    ])
  }
  assert.deepEqual(previewRosterPaste('0042\t架空学生\tM2', []).map(r => [r.furigana, r.grade]), [['', 'M2']])
  assert.deepEqual(previewRosterPaste('0042\t架空学生\t3年目\t', [], 'D').map(r => [r.furigana, r.grade]), [['3年目', 'D']])
  assert.equal(previewRosterPaste('0042\t架空学生\tカクウ\t不明', [])[0].status, 'invalid-grade')
  assert.equal(previewRosterPaste([...base, '余分な値'].join('\t'), [])[0].status, 'invalid')
  assert.equal(previewRosterPaste(STUDENT_HEADERS.join('\t') + '\n' + base.join('\t'), [])[0].length, 2)
})

test('headers map all seven columns in any order and quoted CSV tags are split after parsing', () => {
  const src = '写真ファイル名,学年,タグ,氏名,面談コマ,学籍番号,フリガナ\n' +
    '写真.png,Ｍ１,"造形,映像","架空, 太郎",２,0010,カクウ タロウ'
  const { number, name, furigana, grade, tags, photoFilename, length } = previewRosterPaste(src, [])[0]
  assert.deepEqual({ number, name, furigana, grade, tags, photoFilename, length },
    { number: '0010', name: '架空, 太郎', furigana: 'カクウ タロウ', grade: 'M1', tags: ['造形', '映像'], photoFilename: '写真.png', length: 2 })
  assert.throws(() => previewRosterPaste('学籍番号\t氏名\tタグ\tタグ\n1\t架空\t造形\t映像', []), /列見出しが複数/)
  assert.throws(() => previewRosterPaste('氏名\tフリガナ\t学年\n架空\tカクウ\t1', []), /学籍番号と氏名が必要/)
})

test('a selected roster deduplicates and writes only to its own table and scope', () => {
  const d = blank()
  const a = { kind: 'roster' as const, id: 'a' }
  const z = { kind: 'zemi' as const, id: 'z' }
  d.groups.push({ id: 'z', name: '架空研究室', teacherId: '', photoDir: '' })
  d.attendanceRosters.push(...['a', 'b'].map(id => ({ id, name: id, photoDir: '', notes: '' })))
  d.students.push({ ...newStudent('z'), number: '0001' })
  d.rosterStudents.push({ ...newRosterStudent('b'), number: '0002' })
  const source = '0001\t架空 一\tカクウ イチ\t2\t制作\ta.jpg\t2\n0002\t架空 二\tカクウ ニ\tM1\t映像\tb.jpg\t2'
  const rosterRows = previewRosterPaste(source, existingRosterStudents(d, a))
  assert.equal(addRosterStudents(d, a, rosterRows), 2)
  assert.equal(addRosterStudents(d, a, rosterRows), 0)
  assert.deepEqual(d.rosterStudents.map(s => [s.rosterId, s.number]), [['b', '0002'], ['a', '0001'], ['a', '0002']])
  assert.deepEqual(d.students.map(s => s.number), ['0001'])
  assert.deepEqual(d.rosterStudents[1].tags, ['制作'])
  assert.ok(!('length' in d.rosterStudents[1]))
  const zemiRows = previewRosterPaste(source, existingRosterStudents(d, z))
  assert.equal(zemiRows[0].status, 'registered')
  assert.equal(addRosterStudents(d, z, zemiRows), 1)
  assert.deepEqual(d.students.map(s => [s.groupId, s.number, s.length]), [['z', '0001', 1], ['z', '0002', 2]])
  assert.equal(d.rosterStudents.length, 3)
  assert.throws(() => addRosterStudents(d, { ...a, id: 'missing' }, rosterRows), /取り込み先/)
})

test('academic year rollover advances undergraduates and M1, archives graduates and keeps D', () => {
  const data = blank()
  data.students = ['', 'B1', '2', 'B3', 'B4', 'M1', 'M2', 'D'].map((grade, i) => ({
    ...newStudent(), grade, number: String(i), name: '架空学生',
  }))
  assert.deepEqual(inherit(data).students.map(({ grade, archived }) => [grade, archived]), [
    ['', false], ['2', false], ['3', false], ['4', false], ['4', true], ['M2', false], ['M2', true], ['D', false],
  ])
})

test('photos match embedded numbers and names, avoid digit-prefix mixups and honor explicit assignments', () => {
  const roster = [person('a', '12', '架空 一郎'), person('b', '123', '架空 二郎'),
    person('c', '0007', '山田 花子'), person('d', '20', '架空 四郎', '任意.JPG')]
  const files = ['photo_123final.jpg', '撮影＿山田花子＿写真.png', '任意.JPG', '無関係_012.JPG', 'IMG_12.webp']
  const matches = assignPhotos(files, roster)
  assert.equal(matches.get('a'), 'IMG_12.webp')
  assert.equal(matches.get('b'), 'photo_123final.jpg')
  assert.equal(matches.get('c'), '撮影＿山田花子＿写真.png')
  assert.equal(matches.get('d'), '任意.JPG')
})

test('photo matching leaves multiple files or competing students unresolved for manual review', () => {
  const sameName = [person('a', '01', '山田 花子'), person('b', '02', '山田花子')]
  const image = '山田 花子.jpg'
  assert.equal(assignPhotos([image], sameName).size, 0)
  assert.equal(assignPhotos([image, '山田花子2.jpg'], sameName.slice(0, 1)).size, 0)
  const ranked = assignPhotos([image, '写真_x01山田花子.png'], sameName)
  assert.equal(ranked.get('a'), '写真_x01山田花子.png')
  assert.ok(!ranked.has('b'))
  assert.equal(assignPhotos([image], sameName.slice(0, 1), new Set([image])).size, 0)
})
