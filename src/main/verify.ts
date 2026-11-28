import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { app, dialog } from 'electron'
import type { BrowserWindow } from 'electron'
import Database from 'better-sqlite3'
import ExcelJS from 'exceljs'
import { APP_NAME } from '../shared/branding'
import { demo } from '../shared/demo'
import { blank, id, newCourse, newRosterStudent, newSection, newStudent, newTeacher, TABLES } from '../shared/model'
import type { Data, Term } from '../shared/model'
import type { SearchResult } from '../shared/solver'
import { previewRosterPaste } from '../shared/roster-paste'
import { validate } from '../shared/validator'
import { planZemi } from '../shared/zemi'
import { Store } from './database'
import { createExcel } from './excel'
import { importBook, mergeImport } from './import'
import { createPdf } from './pdf'
import { photoMap } from './photos'

export async function verify(context: {
  store: Store; open: () => Promise<void>; getWindow: () => BrowserWindow
  solveWorker: (data: Data, term: Term, sections: string[], issueKey?: string) => Promise<SearchResult>
}) {
  const { store, open, getWindow, solveWorker } = context
  const folder = resolve(process.env.GAKKA_FIXTURES || 'test/fixtures/photos')
  const output = process.env.GAKKA_QA_OUTPUT
  const save = async (name: string, content: Buffer | Uint8Array) => {
    if (!output) return
    await mkdir(output, { recursive: true })
    await writeFile(join(output, name), content)
  }
  const original = store.list()[0]
  const data = demo(folder)
  data.courses[2].required = false
  const rosterId = id()
  const sampleRoster = { id: rosterId, name: '架空授業の名簿', courseId: data.courses[0].id, photoDir: folder, notes: 'テスト用' }
  data.attendanceRosters.push(sampleRoster)
  data.rosterStudents.push({ ...newRosterStudent(rosterId), number: data.students[0].number, name: '架空 受講生', grade: 'M1' })
  const initial = store.read(original.id)
  assert.equal(initial.data.teachers.length, 0)
  const saved = store.save(original.id, initial.revision, data)
  assert.throws(() => store.save(original.id, initial.revision, blank()), /更新/)
  assert.deepEqual(store.read(original.id).data, saved.data)
  const [snapshot] = store.snapshot(original.id, 'テスト案')
  assert.equal(store.snapshotData(original.id, snapshot.id).courses.length, 9)
  const next = store.inherit(original.id)
  assert.equal(next.data.students.filter(s => s.archived).length, 4)
  assert.equal(next.data.students.filter(s => s.grade === '4' && !s.archived).length, 10)
  assert.notEqual(next.data.teachers[0].id, saved.data.teachers[0].id)
  assert.equal(next.data.attendanceRosters[0].name, sampleRoster.name)
  assert.equal(next.data.attendanceRosters[0].photoDir, folder)
  assert.equal(next.data.attendanceRosters[0].courseId, next.data.courses[0].id)
  assert.notEqual(next.data.attendanceRosters[0].courseId, sampleRoster.courseId)
  assert.deepEqual(next.data.rosterStudents, [])
  const sandbox = store.create('sandbox_check', 'サンプル', true, data)
  assert.equal(store.deleteYear(sandbox.year.id).work.year.id, next.year.id)
  assert.equal(store.list().length, 2)
  const scratch = await mkdtemp(join(tmpdir(), 'gakka-test-'))
  try {
    const backup = join(scratch, 'test.sqlite')
    await store.backup(backup)
    store.save(original.id, saved.revision, blank())
    store.restore(backup)
    assert.equal(store.read(original.id).data.entries.length, data.entries.length)
    const legacy = new Database(backup)
    try {
      legacy.exec(`
        DROP TABLE time_band_rules;
        DROP TABLE attendance_roster_students;
        DROP TABLE attendance_rosters;
        ALTER TABLE courses DROP COLUMN preferred_time_band;
        ALTER TABLE zemi_students DROP COLUMN photo_path;
        ALTER TABLE zemi_students DROP COLUMN meeting_interval;
        ALTER TABLE zemi_students DROP COLUMN meeting_start_week;
        UPDATE snapshots SET payload_json = json_remove(payload_json, '$.timeBandRules', '$.attendanceRosters', '$.rosterStudents');
        PRAGMA user_version = 2;`)
    } finally { legacy.close() }
    store.restore(backup)
    assert.deepEqual(store.snapshotData(original.id, snapshot.id).timeBandRules, [])
    const upgraded = new Store(backup)
    try {
      const old = upgraded.read(original.id)
      assert.equal(old.data.students.length, 14)
      assert.deepEqual(old.data.attendanceRosters, [])
      old.data.timeBandRules.push({ id: id(), term: 'both', grade: 2, length: 2, category: '',
        band: 'afternoon', periods: [], enabled: true, severity: 'error' })
      assert.equal(upgraded.save(original.id, old.revision, old.data).data.timeBandRules.length, 1)
      const prior = upgraded.read(next.year.id)
      prior.data.timeBandRules = old.data.timeBandRules
      upgraded.save(prior.year.id, prior.revision, prior.data)
      const inherited = upgraded.inherit(next.year.id).data.timeBandRules[0]
      assert.equal(inherited.band, 'afternoon')
      assert.notEqual(inherited.id, old.data.timeBandRules[0].id)
    } finally { upgraded.close() }
    const courseTemplate = await createExcel(data, { kind: 'template', template: 'courses' }, original.label)
    courseTemplate.getWorksheet('courses')!.addRow(['架空演習', '前期', '専門講義', 1, 2, 3, 1, '○', 'A,B'])
    const templatePath = join(scratch, 'courses.xlsx')
    await courseTemplate.xlsx.writeFile(templatePath)
    const imported = await importBook(templatePath, 'courses')
    assert.equal(imported.data.sections.length, 2)
    const merged = mergeImport(data, imported.data)
    assert.equal(mergeImport(merged, imported.data).courses.length, merged.courses.length)

    const isolationPath = join(scratch, 'roster-scope.sqlite')
    const isolated = new Store(isolationPath)
    const observer = new Database(isolationPath)
    try {
      const workspace = isolated.read(isolated.list()[0].id)
      const seeded = isolated.save(workspace.year.id, workspace.revision, data)
      observer.exec('CREATE TABLE roster_audit (table_name TEXT, action TEXT)')
      for (const table of [TABLES.students, TABLES.rosterStudents]) for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
        observer.exec(`CREATE TRIGGER audit_${table}_${event} AFTER ${event} ON ${table}
          BEGIN INSERT INTO roster_audit VALUES ('${table}', '${event}'); END;`)
      }
      const changes = () => observer.prepare('SELECT table_name, action FROM roster_audit ORDER BY rowid').all()
      const rows = previewRosterPaste('0042\t架空 監査用', [])
      const independent = isolated.importRoster(seeded.year.id, seeded.revision, { kind: 'roster', id: rosterId }, rows)
      assert.deepEqual(changes(), [{ table_name: TABLES.rosterStudents, action: 'INSERT' }])
      assert.throws(() => isolated.importRoster(seeded.year.id, seeded.revision, { kind: 'zemi', id: data.groups[0].id }, rows), /更新/)
      isolated.importRoster(seeded.year.id, independent.work.revision, { kind: 'zemi', id: data.groups[0].id }, rows)
      assert.deepEqual(changes(), [{ table_name: TABLES.rosterStudents, action: 'INSERT' }, { table_name: TABLES.students, action: 'INSERT' }])
    } finally { observer.close(); isolated.close() }
  } finally { await rm(scratch, { recursive: true, force: true }) }

  const issue = validate(data, 'spring').find(i => i.code === 'grade')
  assert.ok(issue)
  assert.match(issue.text, /1年の必修と重複：/)
  const fixed = await solveWorker(data, 'spring', [], issue.key)
  assert.equal(fixed.status, 'ok')
  assert.equal(fixed.candidates.length, 3)
  assert.ok(fixed.candidates.every(c => c.moves.every(m => !m.before?.locked)))
  const groupId = data.groups[0].id
  const target = { kind: 'zemi' as const, id: groupId }
  const independent = { kind: 'roster' as const, id: rosterId }
  const pictures = await photoMap(data, target)
  const independentPictures = await photoMap(data, independent)
  assert.deepEqual(Object.keys(independentPictures), [data.rosterStudents[0].id])
  assert.equal(Object.keys(pictures).length, 14, 'all fictional portraits must match')
  const manual = structuredClone(data)
  manual.groups[0].photoDir = ''
  manual.students[0].number = 'unmatched'
  manual.students[0].photoPath = join(folder, '01_id.jpg')
  assert.deepEqual(Object.keys(await photoMap(manual, target)), [manual.students[0].id])
  for (const template of [1, 2] as const) {
    const workbook = await createExcel(data, { kind: 'attendance-xlsx', target, template }, original.label, pictures)
    const xlsx = await workbook.xlsx.writeBuffer()
    const readBack = new ExcelJS.Workbook()
    await readBack.xlsx.load(xlsx)
    assert.equal(readBack.worksheets[0].getImages().length, 14)
    await save(`attendance-${template}.xlsx`, new Uint8Array(xlsx))
    const printingData = structuredClone(data)
    if (template === 2) for (let i = 15; i <= 22; i++) printingData.students.push({ ...newStudent(groupId), name: `見本 ${i}`, number: String(i) })
    const pdf = await createPdf(printingData, { kind: 'attendance-pdf', target, template }, original.label, pictures)
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF')
    await save(`attendance-${template}.pdf`, pdf)
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1, `attendance template ${template}`)
    const independentPdf = await createPdf(data, { kind: 'attendance-pdf', target: independent, template }, original.label, independentPictures)
    assert.equal((independentPdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1)
    const independentExcel = await createExcel(data, { kind: 'attendance-xlsx', target: independent, template }, original.label, independentPictures)
    assert.equal(independentExcel.worksheets[0].getImages().length, 1)
  }
  const annual = await createExcel(data, { kind: 'annual' }, original.label)
  assert.deepEqual(annual.worksheets.map(s => s.name), ['前期_総合時間割', '後期_総合時間割', '年間_科目・教員・教室一覧', '教員別_年間担当コマ集計'])
  await save('annual.xlsx', new Uint8Array(await annual.xlsx.writeBuffer()))
  const teachers = await createPdf(data, { kind: 'teacher-pdf' }, original.label, {})
  assert.equal((teachers.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, data.teachers.length)
  await save('teacher.pdf', teachers)

  data.zemi.push(...planZemi(data, groupId, 'spring', '2026-11-02', 4).planned)
  data.overrides.push({ id: id(), groupId, date: '2026-11-03', holiday: true, remark: '祝日' })
  const schedule = { groupId, term: 'spring' as const, start: '2026-11-01', end: '2026-11-30' }
  const pdf = await createPdf(data, { kind: 'zemi-pdf', ...schedule }, original.label, {})
  await save('zemi.pdf', pdf)
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1, 'zemi monthly PDF')
  await save('zemi.xlsx', new Uint8Array(await (await createExcel(data, { kind: 'zemi-xlsx', ...schedule }, original.label)).xlsx.writeBuffer()))
  const matrixCategory = data.courses[0].category
  for (let i = 1; i <= 22; i++) {
    data.teachers.push({ ...newTeacher(), name: `架空教員 ${i}`, code: `DEMO${i}` })
    const course = { ...newCourse(), name: `架空演習 ${i}`, category: matrixCategory }
    data.courses.push(course)
    data.sections.push(newSection(course.id))
  }
  const otherGroup = { id: id(), name: '架空の第二研究室', teacherId: data.teachers[1].id, photoDir: '' }
  data.groups.push(otherGroup)
  data.milestones[0].due = '2026-05-20'
  data.milestones.push({ id: id(), groupId: otherGroup.id, order: 0, label: '架空研究室の追加項目', due: '' })
  data.files.push({ id: id(), studentId: data.students[0].id, milestoneId: data.milestones[0].id,
    path: '架空の計画書.docx', name: '計画書', status: 'reviewed', memo: '架空の指導メモ', updated: '2026-05-20T00:00:00.000Z' })
  store.save(original.id, store.read(original.id).revision, data)

  await open()
  const window = getWindow()
  const render = async (source: string) => {
    try { return await window.webContents.executeJavaScript(source) }
    catch (cause) { throw new Error('Renderer script failed: ' + source, { cause }) }
  }
  const click = (selector: string, text: string) => render(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
    .find(element => element.textContent.trim() === ${JSON.stringify(text)}).click()`)
  const setField = (selector: string, value: string, type: 'input' | 'change') => render(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event(${JSON.stringify(type)}, { bubbles: true }));
  })()`)
  async function screenshot(name: string, selector?: string) {
    if (!output) return
    window.webContents.invalidate()
    await render('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    await new Promise(resolve => setTimeout(resolve, 240))
    const bounds = selector ? await render(`(() => {
      const {left, top, right, bottom} = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      const x = Math.max(0, Math.floor(left) - 8), y = Math.max(0, Math.floor(top) - 8);
      return {x, y, width: Math.min(innerWidth, Math.ceil(right) + 8) - x, height: Math.min(innerHeight, Math.ceil(bottom) + 8) - y};
    })()`) : undefined
    await save(name, (await window.webContents.capturePage(bounds, { stayHidden: true })).toPNG())
  }
  async function waitFor(source: string) {
    const timeout = Date.now() + 12000
    while (Date.now() < timeout) {
      if (await render(source)) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error('Renderer did not reach ' + source + ' | ' + await render('document.body.innerText.slice(-450)'))
  }
  await waitFor('!!document.querySelector(".calendar")')
  await render(`(() => { const p = document.querySelector('select[aria-label="学年度"]'); p.value = ${JSON.stringify(original.id)};
    p.dispatchEvent(new Event('change', { bubbles: true })); })()`)
  await waitFor('document.querySelectorAll(".lesson").length >= 7')
  await waitFor('document.querySelector(".brand img")?.naturalWidth === 1024')
  assert.equal(app.getName(), APP_NAME)
  assert.equal(window.getTitle(), APP_NAME)
  assert.equal(await render('document.title'), APP_NAME)
  assert.equal(await render('document.querySelector(".brand span").textContent'), APP_NAME)
  window.setSize(1080, 680)
  await waitFor('innerWidth <= 1080')
  assert.equal(await render(`document.querySelector('.brand').getBoundingClientRect().right <
    document.querySelector('.top-context').getBoundingClientRect().left &&
    document.querySelector('.top-context').getBoundingClientRect().right < document.querySelector('.offline').getBoundingClientRect().left`), true)
  window.setSize(1440, 920)
  assert.equal(await render('typeof require'), 'undefined')
  assert.equal(await render(`fetch('https://example.invalid').then(() => false, () => true)`), true)
  await screenshot('timetable.png')
  await click('button', '自動配置・修復')
  await waitFor('document.querySelectorAll("[name=schedule-mode]").length === 4')
  await screenshot('schedule-modes.png', '[role=dialog]')
  await click('[role=dialog] button', 'プレビュー実行')
  await waitFor('document.querySelector("main")?.textContent.includes("一括処理の結果")')
  assert.equal(store.read(original.id).data.entries.length, data.entries.length, 'preview must not write')
  assert.equal(await render('document.querySelector(".work-left .pool .count").textContent'), '0')
  await click('button', 'この案を適用')
  await waitFor('!document.querySelector("main")?.textContent.includes("一括処理の結果")')
  const placed = store.read(original.id).data.entries
  assert.ok(placed.length > data.entries.length + 3)
  const locked = data.entries.find(e => e.locked)!
  assert.deepEqual(placed.find(e => e.id === locked.id), locked)
  const roomPlan = await render(`window.api.schedule(${JSON.stringify(original.id)}, 'spring', 'rooms', false)`)
  assert.equal(roomPlan.entries.length, placed.filter(e => e.term === 'spring').length)
  assert.ok(roomPlan.entries.every((e: Data['entries'][number]) => placed.some(old => old.id === e.id && old.day === e.day && old.period === e.period)))
  await render(`(() => {
    const lesson = Array.from(document.querySelectorAll('.lesson')).find(e => e.textContent.includes('デザイン基礎演習'));
    lesson.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));
  })()`)
  await waitFor('!!document.querySelector("[role=dialog] .multi")')
  await click('[role=dialog] button', '教室を解除')
  assert.equal(await render('document.querySelectorAll("[role=dialog] .multi input:checked").length'), 0)
  await click('[role=dialog] button', 'この科目の教室を自動選択')
  assert.equal(await render('document.querySelectorAll("[role=dialog] .multi input:checked").length'), 1)
  await click('[role=dialog] button', 'キャンセル')
  await click('button', '自動配置・修復')
  await render('document.querySelector("[name=schedule-mode][value=rebuild]").click()')
  await click('[role=dialog] button', 'プレビュー実行')
  await waitFor('document.querySelector("[role=dialog] h2")?.textContent === "時間割を組み直す"')
  await click('[role=dialog] button', 'キャンセル')
  for (const [page, title] of [['matrix', 'コマ配分表'], ['master', '条件・マスタ'], ['zemi', '研究室管理'],
    ['meeting', '会議・空き時間'], ['roster', '名簿・出欠表'], ['annual', '年間大学提出出力'],
    ['transfer', '読込・バックアップ'], ['settings', '年度引き継ぎ・設定']]) {
    await render(`document.querySelector('[data-page="${page}"]').click()`)
    await waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(title)}`)
    if (page === 'matrix') {
      assert.equal(await render(`(() => {
        const scroller = document.querySelector('.matrix-scroll');
        scroller.scrollTo(240, 220);
        const rect = scroller.getBoundingClientRect();
        const head = scroller.querySelector('thead th:nth-child(3)').getBoundingClientRect();
        const left = scroller.querySelector('tbody .first').getBoundingClientRect();
        const second = scroller.querySelector('tbody .second').getBoundingClientRect();
        return scroller.scrollTop > 100 && scroller.scrollLeft > 100 && innerHeight - rect.bottom < 25 &&
          Math.abs(head.top - rect.top) < 2 && Math.abs(left.left - rect.left) < 2 && Math.abs(second.left - left.right) < 2;
      })()`), true, 'matrix header and left columns must stay fixed at the viewport edge')
      await screenshot('matrix.png')
    }
    if (page === 'master') {
      await click('[role=tab]', '時間帯集中ルール')
      await click('button', 'ルールを追加')
      await waitFor('!!document.querySelector("[role=dialog]")')
      await setField('[role=dialog] select:nth-of-type(1)', 'fall', 'change')
      await click('[role=dialog] button', '保存')
      await waitFor('document.querySelector(".band-rules tbody tr")?.textContent.includes("後期")')
      const savedRule = store.read(original.id).data.timeBandRules[0]
      assert.equal(savedRule.term, 'fall')
      await click('.band-rules button', '有効')
      await waitFor('document.querySelector(".band-rules button[aria-pressed=false]") !== null')
      assert.equal(store.read(original.id).data.timeBandRules[0].enabled, false)
      await screenshot('time-bands.png')
    }
    if (page === 'zemi') {
      assert.equal(await render('document.querySelectorAll("[role=tab]").length'), 2)
      assert.equal(await render(`(() => {
        const scroller = document.querySelector('.zemi-scroll');
        scroller.scrollTop = 230;
        return scroller.scrollTop > 100 && innerHeight - scroller.getBoundingClientRect().bottom < 30 &&
          Math.abs(scroller.querySelector('thead th').getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 2;
      })()`), true, 'zemi header must stay visible while the calendar scrolls')
      await click('button', '学生と面談頻度を編集')
      await click('[role=dialog] tbody button', '編集')
      const interval = '[role=dialog] .form-grid label:nth-child(7) select'
      const start = '[role=dialog] .form-grid label:nth-child(8) select'
      await setField(interval, '2', 'change')
      await waitFor(`!document.querySelector(${JSON.stringify(start)}).disabled`)
      await setField(start, '2', 'change')
      await screenshot('zemi-frequency.png', '[role=dialog]')
      await click('[role=dialog] button', '保存')
      await waitFor('document.querySelector("[role=dialog] tbody")?.textContent.includes("第2週から")')
      assert.ok(store.read(original.id).data.students.some(s => s.meetingInterval === 2 && s.meetingStartWeek === 2))
      await click('[role=dialog] button', 'Excel から貼り付け')
      await setField('[role=dialog] textarea', '1001\t架空 見本\tカクウ ミホン\tB3\t制作\t01_id.jpg\t2', 'input')
      await waitFor('document.querySelector("[role=dialog] tbody")?.textContent.includes("カクウ ミホン")')
      assert.equal(await render('document.querySelector("[role=dialog] tbody td:nth-child(8)").textContent'), '2')
      await click('[role=dialog] button', 'キャンセル')
      await waitFor('!!document.querySelector("[role=dialog] tbody")')
      await click('[role=dialog] button', '閉じる')
      await waitFor('document.querySelector(".pool-list .badge")?.textContent === "隔週"')
      await click('[role=tab]', '研究ファイル・タイムライン')
      const range = 'select[aria-label="提出状況一覧の出力範囲"]'
      assert.equal(await render(`document.querySelector(${JSON.stringify(range)}).value`), 'current')
      const bookFolder = await mkdtemp(join(tmpdir(), 'gakka-timeline-'))
      const realSaveDialog = dialog.showSaveDialog
      try {
        for (const scope of ['current', 'all']) {
          await setField(range, scope, 'change')
          const path = join(bookFolder, scope + '.xlsx')
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
          await click('button', '提出状況一覧を出力')
          await waitFor(`document.querySelector('[role=status]')?.textContent.includes(${JSON.stringify(path)})`)
          const book = await new ExcelJS.Workbook().xlsx.readFile(path)
          const [matrix, details] = book.worksheets
          assert.equal(matrix.name, '提出状況一覧')
          assert.equal(matrix.getCell('A3').text, scope === 'current' ? '学年' : '担当教員・研究室')
          assert.equal(matrix.getCell(scope === 'current' ? 'D2' : 'E2').text, '2026-05-20')
          assert.equal(matrix.getRow(3).values.toString().includes('架空研究室の追加項目'), scope === 'all')
          if (scope === 'all') assert.equal(matrix.getRow(matrix.rowCount).getCell(matrix.columnCount - 2).text, '0 / 0')
          assert.equal(details.name, 'ファイル詳細')
          assert.equal(details.rowCount, 2)
          assert.equal(details.getCell('G2').text, '架空の指導メモ')
        }
      } finally {
        dialog.showSaveDialog = realSaveDialog
        await rm(bookFolder, { recursive: true, force: true })
      }
    }
    if (page === 'roster') {
      assert.equal(await render('document.querySelector("[data-page=meeting]").nextElementSibling.dataset.page'), 'roster')
      assert.deepEqual(await render('Array.from(document.querySelectorAll("select[aria-label=対象名簿] optgroup"), e => e.label)'),
        ['研究室連携（自動同期）', '授業・行事用（独立名簿）'])
      await waitFor('document.querySelectorAll(".paper img").length === 14')
      await click('button', 'Excel から貼り付け')
      await waitFor('!!document.querySelector("[role=dialog] textarea")')
      await setField('[role=dialog] textarea', '学籍番号\t氏名\n0009\t架空 貼付', 'input')
      await waitFor('document.querySelector("[role=dialog]")?.textContent.includes("1 名を取り込む")')
      await click('[role=dialog] button', '1 名を取り込む')
      await waitFor('document.querySelector(".attendance-controls").textContent.includes("写真一致 14/15")')
      assert.ok(store.read(original.id).data.students.some(s => s.number === '0009' && s.groupId === groupId && s.grade === ''))
      await click('.attendance-controls button', '未一致 1 名を確認')
      await waitFor('document.querySelector(".unmatched-photo")?.textContent.includes("0009")')
      await click('[role=dialog] button', '閉じる')
      await setField('select[aria-label=対象名簿]', 'roster:' + rosterId, 'change')
      await waitFor('document.querySelector(".paper h3")?.textContent.includes("架空授業の名簿")')
      await click('button', 'Excel から貼り付け')
      await setField('[role=dialog] textarea', '学年\t氏名\t学籍番号\nＢ２\t架空 受講一\t0009\n\t架空 受講二\t0200\n不明\t架空 受講三\t0201', 'input')
      await setField('[role=dialog] select', 'M2', 'change')
      await waitFor('document.querySelector("[role=dialog] tbody")?.textContent.includes("M2")')
      await screenshot('roster-paste.png', '[role=dialog]')
      await click('[role=dialog] button', '2 名を取り込む')
      await waitFor('!document.querySelector("[role=dialog]")')
      const imported = store.read(original.id).data
      assert.deepEqual(imported.rosterStudents.filter(s => s.number !== data.rosterStudents[0].number).map(s => [s.number, s.grade]), [['0009', '2'], ['0200', 'M2']])
      assert.equal(imported.students.length, 15)
      const bookFolder = await mkdtemp(join(tmpdir(), 'gakka-roster-book-'))
      const realOpenDialog = dialog.showOpenDialog
      try {
        const book = await createExcel(data, { kind: 'template', template: 'students' }, original.label)
        const input = book.worksheets[0]
        input.addRow(['０００９', '変更しない登録済み学生', '', '', '', '', ''])
        input.addRow(['02', '架空 独立受講生', 'カクウ ドクリツ', 'B2', '制作,映像', '02_id.jpg', 2])
        input.addRow(['0022', '架空 ファイル取込', 'カクウ トリコミ', 'M1', '研究、映像', '03_id.jpg', '２'])
        const path = join(bookFolder, 'students.xlsx')
        await book.xlsx.writeFile(path)
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
        const importButton = 'Excel ファイルから読込（students.xlsx）'
        await click('button', importButton)
        await waitFor('document.querySelector("[role=dialog] tbody")?.textContent.includes("カクウ ドクリツ")')
        assert.equal(await render('document.querySelector("[role=dialog] tbody tr:first-child td:last-child").textContent'), '登録済み')
        assert.ok((await render('document.querySelector("[role=dialog]").textContent')).includes('架空授業の名簿'))
        assert.deepEqual(store.read(original.id).data, imported)
        await click('[role=dialog] button', '2 名を取り込む')
        await waitFor(`document.querySelector(${JSON.stringify('.paper img[alt="架空 独立受講生"]')})?.complete`)
        const independentData = store.read(original.id).data
        assert.deepEqual(independentData.students, imported.students)
        const localStudent = independentData.rosterStudents.find(s => s.rosterId === rosterId && s.number === '02')!
        assert.deepEqual([localStudent.furigana, localStudent.grade, localStudent.tags, localStudent.photoFilename],
          ['カクウ ドクリツ', '2', ['制作', '映像'], '02_id.jpg'])
        assert.ok(!('length' in localStudent))

        await setField('select[aria-label=対象名簿]', 'zemi:' + groupId, 'change')
        await waitFor('document.querySelector(".paper h3")?.textContent.includes("青山研究室")')
        await click('button', importButton)
        await waitFor('document.querySelector("[role=dialog] tbody")?.textContent.includes("カクウ トリコミ")')
        assert.ok((await render('document.querySelector("[role=dialog]").textContent')).includes('青山研究室'))
        assert.equal(await render('Array.from(document.querySelectorAll("[role=dialog] tbody td:last-child")).filter(cell => cell.textContent === "登録済み").length'), 2)
        await click('[role=dialog] button', '1 名を取り込む')
        await waitFor(`document.querySelector(${JSON.stringify('.paper img[alt="架空 ファイル取込"]')})?.complete`)
        const linkedData = store.read(original.id).data
        assert.deepEqual(linkedData.rosterStudents, independentData.rosterStudents)
        const linkedStudent = linkedData.students.find(s => s.number === '0022')!
        assert.deepEqual([linkedStudent.groupId, linkedStudent.furigana, linkedStudent.grade, linkedStudent.tags, linkedStudent.photoFilename, linkedStudent.length],
          [groupId, 'カクウ トリコミ', 'M1', ['研究', '映像'], '03_id.jpg', 2])
      } finally {
        dialog.showOpenDialog = realOpenDialog
        await rm(bookFolder, { recursive: true, force: true })
      }
    }
    if (page === 'transfer') {
      assert.deepEqual(await render(`Array.from(document.querySelectorAll('main select option'), option => [option.value, option.textContent])`),
        [['teachers', '教員テンプレート'], ['courses', '科目テンプレート'], ['students', '学生テンプレート']])
      assert.equal(await render(`document.querySelector('main select').value`), 'teachers')
      assert.match(await render(`window.api.importBook('legacy').catch(error => error.message)`), /取込の種類/)
    }
    if (page === 'meeting' || page === 'transfer' || page === 'settings') await screenshot(page + '.png')
  }
  const remainingData = store.read(next.year.id)
  await render('document.querySelector("[data-page=timetable]").click()')
  const yearSelect = 'select[aria-label="学年度"]'
  await setField(yearSelect, 'manage', 'change')
  await waitFor('document.querySelector("h1")?.textContent === "年度引き継ぎ・設定"')
  await click('button', 'この年度を削除')
  await waitFor(`document.querySelector('[role=dialog]')?.textContent.includes(${JSON.stringify(original.label)})`)
  await click('[role=dialog] button', 'キャンセル')
  assert.equal(store.list().length, 2)
  await click('button', 'この年度を削除')
  await click('[role=dialog] button', '実行する')
  await waitFor(`document.querySelector(${JSON.stringify(yearSelect)})?.value === ${JSON.stringify(next.year.id)}`)
  assert.throws(() => store.read(original.id), /見つかりません/)
  assert.equal(store.snapshots(original.id).length, 0)
  assert.deepEqual(store.read(next.year.id), remainingData)
  assert.throws(() => store.deleteYear(next.year.id), /最後の正式年度/)
  await waitFor('document.querySelector("main")?.textContent.includes("最後の正式年度は削除できません")')
  const newYearLabel = '空白の正式年度を新規作成'
  await click('button', newYearLabel)
  await waitFor(`document.querySelector('[role=dialog] h2')?.textContent === ${JSON.stringify(newYearLabel)}`)
  await click('[role=dialog] button', 'キャンセル')
  await setField(yearSelect, 'new-formal', 'change')
  await waitFor('!!document.querySelector("[role=dialog] input")')
  await setField('[role=dialog] input', next.year.id, 'input')
  await click('[role=dialog] button', '作成する')
  await waitFor('document.querySelector("[role=alert]")?.textContent.includes("すでに存在します")')
  const freshYear = String(Number(next.year.id) + 2)
  await setField('[role=dialog] input', freshYear.replace(/\d/g, digit => String.fromCharCode(digit.charCodeAt(0) + 0xfee0)), 'input')
  await click('[role=dialog] button', '作成する')
  await waitFor(`document.querySelector(${JSON.stringify(yearSelect)})?.value === ${JSON.stringify(freshYear)} &&
    !document.querySelector('[role=dialog]') && document.querySelector('h1')?.textContent === '時間割編集'`)
  assert.deepEqual(store.read(freshYear), { year: { id: freshYear, label: freshYear + '年度', sandbox: false, archived: false }, data: blank(), revision: 0 })
  assert.deepEqual(store.read(next.year.id), remainingData)
  if (app.isPackaged) {
    const manual = await readFile(join(process.resourcesPath, '操作マニュアル.pdf'))
    assert.equal(manual.subarray(0, 4).toString(), '%PDF')
    const license = await readFile(join(process.resourcesPath, 'LICENSE'), 'utf8')
    assert.match(license, /^# PolyForm Noncommercial License 1\.0\.0/)
  }
  console.log('Desktop verified: IPC, SQLite, blank formal year and year deletion, worker, privacy controls, 9 pages, roster workbook scope and photo refresh, Excel and A4 PDF.')
}
