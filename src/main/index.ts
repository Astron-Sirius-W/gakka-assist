import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { randomUUID } from 'node:crypto'
import { Store } from './database'
import { createExcel } from './excel'
import { importBook, mergeImport, readRosterBook } from './import'
import type { PastedStudent } from '../shared/roster-paste'
import { createPdf } from './pdf'
import { localRealPath, photoMap, readPortrait, requireLocal } from './photos'
import { blank, rosterDetails } from '../shared/model'
import type { Term, Data, RosterTarget } from '../shared/model'
import type { ExportRequest, ImportPreview, Template } from '../shared/io-types'
import { demo } from '../shared/demo'
import type { SearchResult } from '../shared/solver'
import type { BatchMode, BatchResult } from '../shared/batch-schedule'
import { APP_NAME } from '../shared/branding'

const VERIFY = process.argv.includes('--verify')
const GUIDE = !app.isPackaged && process.argv.includes('--manual-demo')
const GUIDE_PDF = !app.isPackaged && process.argv.includes('--manual-pdf')
const HEADLESS = VERIFY || GUIDE || GUIDE_PDF
const APP_URL = 'gakka://app/'
const renderer = join(__dirname, '../renderer')
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }
const RESEARCH = /\.(pdf|docx?|xlsx?|xlsm|pptx?|od[stp]|pages|numbers|key|txt|md|csv|rtf|jpe?g|png|webp|gif|tiff?|bmp|psd|ai|mp4|mov|wav|mp3|zip)$/i
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
app.setName(APP_NAME)
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
app.commandLine.appendSwitch('dns-prefetch-disable')
app.commandLine.appendSwitch('disable-domain-reliability')
protocol.registerSchemesAsPrivileged([{ scheme: 'gakka', privileges: { standard: true, secure: true } }])
if (!HEADLESS && !app.requestSingleInstanceLock()) app.quit()
let win: BrowserWindow | undefined
let store: Store
let pendingImport: ImportPreview | null = null

function register() {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, done) =>
    done({ cancel: /^(https?|wss?|ftp|file):/i.test(url) }))
  session.defaultSession.setPermissionRequestHandler((_contents, _perm, done) => done(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.on('will-download', event => event.preventDefault())
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', event => event.preventDefault())
    contents.on('will-frame-navigate', event => event.preventDefault())
    contents.on('will-attach-webview', event => event.preventDefault())
  })
  protocol.handle('gakka', async request => {
    const url = new URL(request.url)
    if (url.hostname !== 'app' || request.method !== 'GET') return new Response(null, { status: 404 })
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (!/^\/(index\.html|assets\/[a-zA-Z0-9_.-]+\.(js|css|svg))$/.test(path)) return new Response(null, { status: 404 })
    try {
      const bytes = await readFile(join(renderer, path))
      return new Response(bytes, { headers: { 'content-type': MIME[extname(path)], 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } })
    } catch { return new Response(null, { status: 404 }) }
  })
}

function handle<T extends unknown[]>(channel: string, fn: (...args: T) => unknown) {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame?.url !== APP_URL) {
      throw new Error('許可されていない操作です。')
    }
    return fn(...args as T)
  })
}
async function choose(properties: ('openFile' | 'openDirectory')[], name?: string, extensions?: string[], defaultPath?: string) {
  const result = await dialog.showOpenDialog(win!, { properties, defaultPath, filters: name && extensions ? [{ name, extensions }] : undefined })
  return result.canceled || !result.filePaths[0] ? null : localRealPath(result.filePaths[0])
}
async function destination(defaultPath: string, extensions: string[]) {
  const result = await dialog.showSaveDialog(win!, { defaultPath, filters: [{ name: extensions.join('/').toUpperCase(), extensions }] })
  return result.canceled || !result.filePath ? null : requireLocal(result.filePath)
}

function runSolver<T>(workerData: object, milliseconds: number, fallback?: T) {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'solver.cjs'), { workerData })
    const timer = setTimeout(() => {
      void worker.terminate()
      if (fallback) resolve(fallback)
      else reject(new Error('制限時間内に配置案を作成できませんでした。'))
    }, milliseconds)
    worker.once('message', result => { clearTimeout(timer); void worker.terminate(); resolve(result) })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
  })
}
function solveWorker(data: Data, term: Term, sectionIds: string[], issueKey?: string) {
  return runSolver<SearchResult>({ data, term, sectionIds, issueKey }, 3200,
    { status: 'timeout', candidates: [], reasons: ['制限時間内に修正案を見つけられませんでした。'] })
}

function validDates(start: string, end: string) {
  const time = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) ? Date.parse(s + 'T12:00:00Z') : NaN
  const a = time(start), b = time(end)
  return Number.isFinite(a) && Number.isFinite(b) && new Date(a).toISOString().startsWith(start) &&
    new Date(b).toISOString().startsWith(end) && b >= a && b - a <= 183 * 86400000
}
function handlers() {
  handle('open-manual', async () => {
    const path = app.isPackaged ? join(process.resourcesPath, '操作マニュアル.pdf') : join(__dirname, '../../docs/操作マニュアル.pdf')
    const message = await shell.openPath(path)
    if (message) throw new Error('操作マニュアルを開けませんでした。')
  })
  handle('years', () => store.list())
  handle('read', (year: string) => store.read(year))
  handle('save', (year: string, revision: number, data: Data) => store.save(year, revision, data))
  handle('create', (label: string, example?: boolean) => store.create('sandbox_' + randomUUID(), label, true, example ? demo() : blank()))
  handle('create-formal-year', (year: string) => store.createFormalYear(year))
  handle('inherit', (year: string) => store.inherit(year))
  handle('delete-year', (year: string) => store.deleteYear(year))
  handle('snapshots', (year: string) => store.snapshots(year))
  handle('snapshot', (year: string, name: string) => store.snapshot(year, name))
  handle('snapshot-data', (year: string, snap: string) => store.snapshotData(year, snap))
  handle('backup', async () => {
    const path = await destination('学科運営バックアップ.sqlite', ['sqlite'])
    if (!path) return null
    await store.backup(path); return path
  })
  handle('restore', async () => {
    const path = await choose(['openFile'], 'SQLite', ['sqlite', 'db'])
    if (!path) return null
    const confirm = await dialog.showMessageBox(win!, { type: 'warning', title: 'バックアップから復元',
      message: '現在の全年度データを選択したバックアップで置き換えます。', detail: basename(path),
      buttons: ['キャンセル', '復元する'], defaultId: 0, cancelId: 0 })
    return confirm.response === 1 ? store.restore(path) : null
  })
  handle('import-book', async (kind: Template) => {
    if (!['teachers', 'courses', 'students'].includes(kind)) throw new Error('取込の種類を選んでください。')
    pendingImport = null
    const path = await choose(['openFile'], 'Excel', ['xlsx'])
    if (!path) return null
    if (extname(path).toLowerCase() !== '.xlsx') throw new Error('標準テンプレートの .xlsx ファイルを選択してください。')
    pendingImport = await importBook(path, kind)
    return pendingImport
  })
  handle('read-roster-book', async () => {
    const path = await choose(['openFile'], 'Excel', ['xlsx'])
    if (!path) return null
    if (extname(path).toLowerCase() !== '.xlsx') throw new Error('students.xlsx 形式のファイルを選択してください。')
    return readRosterBook(path)
  })
  handle('import-roster', (year: string, revision: number, target: RosterTarget, rows: PastedStudent[]) =>
    store.importRoster(year, revision, target, rows))
  handle('apply-import', (year: string, revision: number, group: string) => {
    if (!pendingImport) throw new Error('ファイルを先に読み込んでください。')
    const current = store.read(year)
    const imported = structuredClone(pendingImport.data)
    if (group && current.data.groups.some(g => g.id === group)) imported.students.forEach(s => { s.groupId = group })
    const saved = store.save(year, revision, mergeImport(current.data, imported))
    pendingImport = null
    return saved
  })
  handle('photos', (year: string, target: RosterTarget) => photoMap(store.read(year).data, target))
  handle('select-folder', () => choose(['openDirectory']))
  handle('select-file', () => choose(['openFile']))
  handle('select-photo', async (year: string, target: RosterTarget) => {
    const folder = rosterDetails(store.read(year).data, target).photoDir
    const initial = folder ? await localRealPath(folder).catch(() => undefined) : undefined
    const path = await choose(['openFile'], '画像', ['jpg', 'jpeg', 'png', 'webp'], initial)
    if (path && !await readPortrait(path)) throw new Error('読み込める 20 MB 以下の画像を選択してください。')
    return path
  })
  handle('open-file', async (year: string, record: string, folder: boolean) => {
    const file = store.read(year).data.files.find(f => f.id === record)
    if (!file) throw new Error('ファイルが登録されていません。')
    const path = await localRealPath(file.path)
    if (!(await stat(path)).isFile()) throw new Error('ファイルが見つかりません。')
    if (folder) { shell.showItemInFolder(path); return }
    if (!RESEARCH.test(path)) throw new Error('このファイル形式はシステムから直接開けません。格納先を表示してください。')
    const message = await shell.openPath(path)
    if (message) throw new Error(message)
  })
  handle('solve', (year: string, term: Term, sections: string[], key?: string) => solveWorker(store.read(year).data, term, sections, key))
  handle('schedule', (year: string, term: Term, mode: BatchMode, resetRooms: boolean) => {
    if (!['unplaced', 'rooms', 'rebuild'].includes(mode)) throw new Error('実行するモードを選択してください。')
    return runSolver<BatchResult>({ data: store.read(year).data, term, mode, resetRooms }, 10000)
  })
  handle('export-book', async (year: string, request: ExportRequest) => {
    const { data, year: y } = store.read(year)
    if ((request.kind === 'zemi-xlsx' || request.kind === 'zemi-pdf') && !validDates(request.start, request.end)) {
      throw new Error('183 日以内の有効な出力期間を指定してください。')
    }
    const extension = request.kind.endsWith('-pdf') ? 'pdf' : 'xlsx'
    const titles: Record<string, string> = { annual: '大学提出用_年間時間割', matrix: 'コマ配分表',
      'teacher-xlsx': '教員別確認票', 'teacher-pdf': '教員別確認票', 'zemi-xlsx': '研究室個別指導',
      'zemi-pdf': '研究室個別指導', 'attendance-xlsx': '写真付き出欠表', 'attendance-pdf': '写真付き出欠表', timeline: '研究ファイル提出状況' }
    const suffix = request.kind === 'timeline' && request.groupId === undefined ? '_全研究室' : ''
    const name = request.kind === 'template' ? request.template : y.label.replace(/[<>:"/\\|?*]/g, '_') + '_' + titles[request.kind] + suffix
    const path = await destination(name + '.' + extension, [extension])
    if (!path) return null
    const photos = request.kind === 'attendance-pdf' || request.kind === 'attendance-xlsx' ? await photoMap(data, request.target) : {}
    if (extension === 'pdf') await writeFile(path, await createPdf(data, request, y.label, photos))
    else await (await createExcel(data, request, y.label, photos)).xlsx.writeFile(path)
    return path
  })
}

function open() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1080, minHeight: 680, show: false, backgroundColor: '#f4f7fb',
    title: APP_NAME, autoHideMenuBar: true,
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../build/icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), nodeIntegration: false, sandbox: true,
      contextIsolation: true, devTools: !app.isPackaged,
      offscreen: GUIDE || VERIFY && Boolean(process.env.GAKKA_QA_OUTPUT), backgroundThrottling: !HEADLESS },
  })
  win.once('ready-to-show', () => { if (!HEADLESS) win?.show() })
  win.on('closed', () => { win = undefined })
  return win.loadURL(APP_URL)
}
app.whenReady().then(async () => {
  register()
  Menu.setApplicationMenu(process.platform === 'darwin' ?
    Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)
  store = new Store(HEADLESS ? ':memory:' : join(app.getPath('userData'), 'workbench.sqlite'))
  handlers()
  if (VERIFY) {
    const { verify } = await import('./verify')
    await verify({ store, open, getWindow: () => win!, solveWorker })
    app.exit(0)
  } else if (GUIDE) {
    const { createCourseDemonstration } = await import('./manual-demo')
    await createCourseDemonstration({ store, open, getWindow: () => win! })
    app.exit(0)
  } else if (GUIDE_PDF) {
    const { printCourseManual } = await import('./course-manual')
    await printCourseManual()
    app.exit(0)
  } else await open()
}).catch(error => {
  if (HEADLESS) console.error(error)
  else dialog.showErrorBox('起動できませんでした', error instanceof Error ? error.message : String(error))
  app.exit(1)
})
app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus() })
app.on('activate', () => { if (!win && !HEADLESS && store) void open() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !HEADLESS) app.quit() })
app.on('before-quit', () => { store?.close() })
