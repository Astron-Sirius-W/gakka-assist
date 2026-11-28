import assert from 'node:assert/strict'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { dialog } from 'electron'
import type { BrowserWindow } from 'electron'
import { autoSchedule } from '../shared/batch-schedule'
import { blank, id, newRoom, place, sectionName, TERMS, MILESTONES } from '../shared/model'
import type { Data, Role, Slot, Student } from '../shared/model'
import { freeRooms } from '../shared/room-choices'
import { addRosterStudents, previewRosterRows, STUDENT_HEADERS } from '../shared/roster-paste'
import { freeTimes, validate } from '../shared/validator'
import { planZemi, shiftDate } from '../shared/zemi'
import { Store } from './database'
import { createExcel } from './excel'
import { importBook, mergeImport, readRosterBook } from './import'
import { photoMap } from './photos'

const label = '2026年度 シリコンバレー×杭州AIコース（演習）'
const norm = (name: string) => name.normalize('NFKC').replace(/\s+/gu, '')

async function courseData(source: string): Promise<Data> {
  const [teachers, courses, table] = await Promise.all([
    importBook(join(source, 'teachers.xlsx'), 'teachers'),
    importBook(join(source, 'courses.xlsx'), 'courses'),
    readFile(join(source, '科目 × 担当教員 对应表（32 门・全分班）.md'), 'utf8'),
  ])
  const data = mergeImport(mergeImport(blank(), teachers.data), courses.data)
  const role = /^\s*(?:([A-Z])：)?(.+?)\s+`([●◎○])`\s*$/u
  for (const line of table.trim().split(/\r?\n/u).slice(2)) {
    if (!line.startsWith('|')) continue
    const [term, , titled, , , staff] = line.split('|').slice(1, -1).map(text => text.trim())
    const [, name, classes] = /^(.*?)(?:（([A-Z](?:\s*\/\s*[A-Z])*)）)?$/u.exec(titled)!
    const title = name === 'AI四天王比較文化論' ? 'AI比較文化論' : name
    const course = data.courses.find(c => c.name === title && ({ spring: '前期', fall: '後期', full_year: '通年' })[c.term] === term)
    assert.ok(course, `Course lookup: ${name}`)
    for (const person of staff.split(' ／ ')) {
      const match = role.exec(person)
      assert.ok(match, person)
      const [, subClass, raw, symbol] = match
      const teacher = data.teachers.find(t => norm(t.name) === norm(raw)) ?? data.teachers.find(t => norm(t.name).startsWith(norm(raw)))
      const section = data.sections.find(s => s.courseId === course.id && s.suffix === (subClass || classes || ''))
      assert.ok(teacher && section, `${titled}: ${person}`)
      data.assignments.push({ id: id(), sectionId: section.id, teacherId: teacher.id, role: symbol as Role })
    }
  }
  for (const section of data.sections) {
    const course = data.courses.find(c => c.id === section.courseId)!
    const assigned = data.assignments.filter(item => item.sectionId === section.id).length
    assert.ok(assigned > 0, sectionName(data, section.id))
    if (course.teacherCount !== assigned) section.teacherCount = assigned
    if (course.required && course.length === 2) {
      course.phase = course.grade === 1 ? 1 : 3
      course.pc = true
    }
  }
  const rooms = [
    ['AI-401', 'モデル実習室', true, true, 'strong'], ['AI-405', '映像・GPU 実習室', true, true, 'strong'],
    ['AI-501', 'メディア工房', true, true, 'strong'], ['AI-403', '講義室 A', false, false, 'normal'],
    ['AI-503', '講義室 B', false, true, 'normal'], ['AI-602', '演習室', false, false, 'normal'],
    ['AI-604', '会議室', false, false, 'normal'],
  ] as const
  data.rooms = rooms.map(([code, name, pc, blackout, wifi]) => ({ ...newRoom(), code, name, pc, blackout, wifi, floor: Number(code[3]), capacity: pc ? 28 : 42 }))
  data.rooms[0].adjacent = [data.rooms[1].id]
  const base = data.courses[0]
  base.preferredRooms = data.rooms.slice(0, 2).map(r => r.id)
  data.availability.push({ id: id(), teacherId: data.teachers[0].id, term: 'spring', day: 'wed', period: 5, status: 'committee', label: '学科委員会' },
    { id: id(), teacherId: data.teachers[3].id, term: 'spring', day: 'fri', period: 5, status: 'ng', label: '出講不可' })
  data.timeBandRules.push({ id: id(), term: 'both', grade: 2, length: 2, category: '', band: 'afternoon', periods: [], severity: 'error', enabled: true },
    { id: id(), term: 'both', grade: 2, length: 1, category: '', band: 'morning', periods: [], severity: 'warning', enabled: true })
  const section = data.sections.find(s => s.courseId === base.id && s.suffix === 'A')!
  data.entries.push({ ...place(section.id, 'spring', 'mon', 1, 2), roomIds: base.preferredRooms, locked: true })
  return data
}

async function rosterData(data: Data, source: string, assets: string) {
  const book = await readRosterBook(join(source, 'students.xlsx'))
  const photos = join(source, '学生写真')
  const portablePhotos = join(assets, '学生写真')
  const research = join(assets, '研究ファイル')
  await mkdir(portablePhotos, { recursive: true })
  await mkdir(research, { recursive: true })
  for (const file of await readdir(photos, { withFileTypes: true })) {
    if (file.isFile() && /\.jpe?g$/iu.test(file.name)) await copyFile(join(photos, file.name), join(portablePhotos, file.name))
  }
  const rosterId = id()
  data.attendanceRosters.push({ id: rosterId, name: 'AI 成果交流会・全学年', photoDir: photos, notes: '学年横断の独立名簿。研究室の所属とは別に管理します。' })
  assert.equal(addRosterStudents(data, { kind: 'roster', id: rosterId }, previewRosterRows(book.rows, [])), 14)
  data.groups = [
    { id: id(), name: 'マルチモーダル研究室', teacherId: data.teachers[0].id, photoDir: photos },
    { id: id(), name: 'AI評価・設計研究室', teacherId: data.teachers[3].id, photoDir: photos },
  ]
  const rows = previewRosterRows(book.rows, []).filter(row => row.grade === '3' || row.grade === '4')
  data.groups.forEach((group, i) => {
    addRosterStudents(data, { kind: 'zemi', id: group.id }, rows.filter((_, index) => index % 2 === i))
    MILESTONES.forEach((name, order) => data.milestones.push({ id: id(), groupId: group.id, label: name, order,
      due: shiftDate('2026-04-20', order * 14 + i * 7) }))
  })
  assert.equal(rows.length, 6)
  const preferred: Slot[] = [{ day: 'tue', period: 3 }, { day: 'tue', period: 4 },
    { day: 'wed', period: 2 }, { day: 'thu', period: 3 }, { day: 'fri', period: 2 }, { day: 'fri', period: 4 }]
  data.students.forEach((student, index) => {
    const interval = (index % 4 + 1) as Student['meetingInterval']
    Object.assign(student, { meetingInterval: interval, meetingStartWeek: index % 3 === 1 ? 2 : 1, length: index % 3 === 1 ? 2 : 1,
      preferred: [...preferred.slice(index), ...preferred.slice(0, index)],
      tags: [student.grade === '4' ? '卒業研究' : '基礎研究', index % 2 ? '評価設計' : 'マルチモーダル'] })
  })
  const topics = ['図版とキャプションの対応確認', '画像から要約までの評価手順', '字幕と要約の用語チェック',
    '説明文の事実確認', '比較実験の評価項目', '初稿に対するレビューの記録']
  for (const [i, student] of data.students.entries()) {
    const items = data.milestones.filter(m => m.groupId === student.groupId)
    for (const step of [0, 1].slice(0, i % 3 ? 2 : 1)) {
      const item = items[step]
      const name = `${student.name}_${step === 0 ? '研究計画' : '中間要旨'}.txt`
      const path = join(research, name)
      const memo = step ? '評価手順の図を追加し、比較表を添付する。' : '研究の問いと評価対象を先に明文化する。'
      await writeFile(path, `シリコンバレー×杭州AIコース・架空演習\n${student.name} / ${item.label}\n\n主題：${topics[i]}\n方法：教材用の少数サンプルで、入力・出力・評価理由を表にまとめる。\n指導メモ：${memo}\n`)
      data.files.push({ id: id(), studentId: student.id, milestoneId: item.id, name, path,
        status: step ? i % 2 ? 'submitted' : 'pending' : 'reviewed', memo, updated: shiftDate('2026-04-20', i + step * 14) + 'T09:00:00.000Z' })
    }
  }
  return rosterId
}

export async function createCourseDemonstration(context: {
  store: Store; open: () => Promise<void>; getWindow: () => BrowserWindow
}) {
  const { store, open, getWindow } = context
  const { GAKKA_MANUAL_SOURCE, GAKKA_MANUAL_OUTPUT, GAKKA_MANUAL_ASSETS } = process.env
  assert.ok(GAKKA_MANUAL_SOURCE && GAKKA_MANUAL_OUTPUT && GAKKA_MANUAL_ASSETS, 'Set the manual source, output and attachment directories.')
  const source = resolve(GAKKA_MANUAL_SOURCE), out = resolve(GAKKA_MANUAL_OUTPUT), assets = resolve(GAKKA_MANUAL_ASSETS)
  const captures = join(out, 'screens')
  await mkdir(captures, { recursive: true })
  const data = await courseData(source)
  const rosterId = await rosterData(data, source, assets)
  const existing = store.list()[0]
  const year = existing.id === '2026' ? existing : store.createFormalYear('2026').year
  store.save(year.id, store.read(year.id).revision, data)
  store.snapshot(year.id, '出講条件確認・基礎演習固定')

  await open()
  const window = getWindow()
  const js = (script: string) => window.webContents.executeJavaScript(script)
  const click = (text: string, selector = 'button') => js(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e => e.textContent.trim() === ${JSON.stringify(text)}).click()`)
  const set = (selector: string, value: string, type = 'change') => js(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event(${JSON.stringify(type)}, {bubbles: true}));
  })()`)
  const page = async (name: string) => {
    await js(`document.querySelector('[data-page=${name}]').click()`)
    await wait(`document.querySelector('main').classList.contains('main-${name}')`)
  }
  async function wait(condition: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await js(condition)) return
      await new Promise(resolve => setTimeout(resolve, 110))
    }
    throw new Error('Screen did not reach ' + condition + ' | ' + await js('document.body.innerText.slice(-400)'))
  }
  async function snap(name: string, selector = 'main') {
    window.webContents.invalidate()
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    await new Promise(resolve => setTimeout(resolve, 270))
    const bounds = await js(`(() => {
      const {left, top, right, bottom} = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      const x = Math.max(0, Math.floor(left) - 5), y = Math.max(0, Math.floor(top) - 4);
      return {x,y,width:Math.min(innerWidth,Math.ceil(right)+5)-x,height:Math.min(innerHeight,Math.ceil(bottom)+4)-y};
    })()`)
    const image = await window.webContents.capturePage(bounds, { stayHidden: true })
    await writeFile(join(captures, name + '.jpg'), image.toJPEG(92))
  }
  const close = () => js('document.querySelector("[role=dialog] header button").click()')
  await wait('!!document.querySelector(".calendar")')
  const yearSelect = 'select[aria-label="学年度"]'
  await set(yearSelect, year.id)
  await wait(`document.querySelector(${JSON.stringify(yearSelect)}).value === ${JSON.stringify(year.id)} && !!document.querySelector(".lesson")`)
  await click('自動配置・修復')
  await snap('modes', '[role=dialog]')
  await click('プレビュー実行', '[role=dialog] button')
  await wait('document.querySelector(".work-right")?.textContent.includes("一括処理の結果")')
  await snap('preview', '.workbench')
  await click('この案を適用')
  await wait('!document.querySelector(".preview-bar")')
  const placed = store.read(year.id)
  await page('zemi')
  await click('半期分を仮配置')
  await click('仮配置を確認', '[role=dialog] button')
  await wait('document.querySelector("[role=dialog]").textContent.includes("この仮配置を保存")')
  await snap('zemi-plan', '[role=dialog]')
  await close()
  data.entries = placed.data.entries
  const fall = autoSchedule(data, 'fall', 'unplaced')
  assert.deepEqual(fall.failures, [])
  data.entries.push(...fall.entries)
  assert.ok(!validate(data, undefined, true).length)

  const required = [data.teachers[0].id, data.teachers[3].id]
  const optional = [data.teachers[4].id]
  const free = freeTimes(data, 'spring', required, optional).find(s => s.required === required.length && s.optional && s.day === 'fri')!
  assert.ok(free)
  const occupied = { ...place('', 'spring', free.day, free.period, 1) }
  const roomId = freeRooms(data, occupied).find(r => r.code === 'AI-604')?.id ?? freeRooms(data, occupied)[0].id
  data.meetings.push({ id: id(), title: 'AI 成果交流会・担当者確認', term: 'spring', date: '', day: free.day, period: free.period, length: 1, required, optional, roomId })
  for (const group of data.groups) {
    data.overrides.push({ id: id(), groupId: group.id, date: '2026-04-29', holiday: true, remark: '昭和の日' })
    const planned = planZemi(data, group.id, 'spring', '2026-04-06', 15)
    assert.ok(planned.planned.length > 10)
    data.zemi.push(...planned.planned)
  }
  assert.ok(TERMS.every(term => !validate(data, term, true).length))
  store.save(year.id, placed.revision, data)
  store.snapshot(year.id, '前期・後期の検収用配置')
  await window.loadURL('gakka://app/')
  await wait('!!document.querySelector(".calendar") && document.querySelectorAll(".lesson").length > 12')
  await snap('timetable')
  await js(`document.querySelectorAll('.lesson')[1].dispatchEvent(new MouseEvent('dblclick', {bubbles:true}))`)
  await snap('placement', '[role=dialog]')
  await close()
  await click('案を比較')
  await wait('document.querySelector(".snapshot-list")?.textContent.includes("検収用配置")')
  await snap('snapshots', '[role=dialog]')
  await close()

  await page('transfer')
  await snap('transfer')
  const selectOpen = dialog.showOpenDialog
  try {
    for (const kind of ['teachers', 'courses']) {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [join(source, kind + '.xlsx')] })
      await set('main select', kind)
      await click('ファイルを選択して確認')
      await wait('!!document.querySelector("[role=dialog] tbody")')
      await snap('import-' + kind, '[role=dialog]')
      await close()
    }
  } finally { dialog.showOpenDialog = selectOpen }
  await page('master')
  await snap('teachers')
  for (const [text, name] of [['科目・ペア設定', 'courses'], ['教室・設備', 'rooms'], ['時間帯集中ルール', 'bands']]) {
    await click(text, '[role=tab]')
    await snap(name)
  }
  await page('matrix')
  await snap('matrix')

  await page('roster')
  await set('select[aria-label="対象名簿"]', 'roster:' + rosterId)
  await wait('document.querySelectorAll(".paper img").length === 14')
  await snap('roster')
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [join(source, 'students.xlsx')] })
  try {
    await click('Excel ファイルから読込（students.xlsx）')
    await wait('document.querySelector("[role=dialog] tbody")?.textContent.includes("登録済み")')
    await snap('roster-import', '[role=dialog]')
    await close()
  } finally { dialog.showOpenDialog = selectOpen }
  await click('Excel から貼り付け')
  await set('[role=dialog] textarea', STUDENT_HEADERS.join('\t') +
    '\n3XXD15002\tClaude\tクロード\t3\t評価設計\t3XXD15002_claude.jpg\t2' +
    '\nDEMO-2026-01\t架空 見学者\tカクウ ケンガクシャ\t4\t見学\t\t1', 'input')
  await wait('document.querySelector("[role=dialog] tbody")?.textContent.includes("取り込み対象")')
  await snap('paste', '[role=dialog]')
  await close()
  await set('select[aria-label="対象名簿"]', 'zemi:' + data.groups[0].id)
  await wait('document.querySelectorAll(".paper img").length === 3')
  await snap('linked-roster')

  await page('zemi')
  await wait('!!document.querySelector(".zemi-calendar")')
  await snap('zemi')
  await click('学生と面談頻度を編集')
  await js('document.querySelectorAll("[role=dialog] tbody button")[1].click()')
  await wait('document.querySelector("[role=dialog]").textContent.includes("開始週")')
  await snap('frequency', '[role=dialog]')
  await close()
  await close()
  await click('研究ファイル・タイムライン', '[role=tab]')
  await snap('timeline')
  await page('meeting')
  await js(`(() => {
    const rows = document.querySelectorAll('main .multi');
    rows[0].querySelectorAll('input')[0].click();
    rows[0].querySelectorAll('input')[3].click();
    const optional = Array.from(rows[1].querySelectorAll('label')).find(e => e.textContent.trim() === ${JSON.stringify(data.teachers[4].name)});
    optional?.querySelector('input').click();
  })()`)
  await wait('!!document.querySelector(".heatmap") && document.querySelector("main").textContent.includes("AI 成果交流会・担当者確認")')
  await snap('meeting')
  await page('annual')
  await wait('document.querySelector("main").textContent.includes("24 / 24")')
  await snap('annual')
  await page('settings')
  await snap('settings')
  await click('空白の正式年度を新規作成')
  await set('[role=dialog] input', '2027', 'input')
  await snap('year', '[role=dialog]')
  await close()

  const backup = join(out, '2026年度_AIコース演習.sqlite')
  await store.backup(backup)
  const restored = new Store(':memory:')
  try {
    restored.restore(backup)
    const saved = restored.read(year.id).data
    assert.deepEqual(saved, store.read(year.id).data)
    assert.ok(saved.students.every(s => s.grade === '3' || s.grade === '4'))
    assert.equal(saved.rosterStudents.length, 14)
    assert.equal(Object.keys(await photoMap(saved, { kind: 'roster', id: rosterId })).length, 14)
    assert.equal(saved.entries.length, saved.sections.filter(s => saved.courses.find(c => c.id === s.courseId)?.term !== 'full_year').length +
      2 * saved.sections.filter(s => saved.courses.find(c => c.id === s.courseId)?.term === 'full_year').length)
    const workbook = await createExcel(saved, { kind: 'timeline' }, label)
    await workbook.xlsx.writeFile(join(out, '研究ファイル提出状況_全研究室.xlsx'))
    const annual = await createExcel(saved, { kind: 'annual' }, label)
    await annual.xlsx.writeFile(join(out, '大学提出用_年間時間割.xlsx'))
    const summary = { courses: saved.courses.length, sections: saved.sections.length, teachers: saved.teachers.length,
      assignments: saved.assignments.length, spring: saved.entries.filter(e => e.term === 'spring').length, fall: saved.entries.filter(e => e.term === 'fall').length,
      students: saved.students.length, roster: saved.rosterStudents.length, consultations: saved.zemi.length, files: saved.files.length }
    await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2))
    console.log('Course demonstration verified:', summary)
  } finally { restored.close() }
}
