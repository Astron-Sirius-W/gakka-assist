import { BrowserWindow } from 'electron'
import { DAYS, TERMS, TERM_NAMES, dateDay, dayText, periodBlock, roomText, rosterDetails, sectionName, teacherIds } from '../shared/model'
import type { Data } from '../shared/model'
import { shiftDate, zemiBlock, zemiClasses } from '../shared/zemi'
import type { ExportRequest, PhotoMap } from '../shared/io-types'

const html = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const heading = (title: string, subtitle = '') => `<header><h1>${html(title)}</h1><p>${html(subtitle)}</p></header>`
const chunks = <T>(array: T[], size: number) => Array.from({ length: Math.ceil(array.length / size) }, (_, i) => array.slice(i * size, (i + 1) * size))
const img = (src?: string) => src?.startsWith('data:image/jpeg;base64,') ? `<img src="${html(src)}" alt="">` : '<span class="photo">写真</span>'
export function printMarkup(data: Data, request: ExportRequest, year: string, photos: PhotoMap = {}) {
  let pages: string[] = []
  const landscape = request.kind === 'zemi-pdf'
  if (request.kind === 'attendance-pdf') {
    const { name, students } = rosterDetails(data, request.target)
    if (!students.length) throw new Error('出力する学生を登録してください。')
    if (request.template === 1) pages = chunks([...students], 16).map((list, index) =>
      heading(`${name}　特別行事 出欠票`, `${year}　実施日：　　　　年　　　月　　　日　　${index + 1} ページ`) +
      '<div class="cards">' + list.map(s => `<article>${img(photos[s.id])}<div><strong>${html(s.name)}</strong><br>${html(s.number)}<p>□ 出席　□ 遅刻　□ 欠席　□ 公欠</p><div class="line">備考</div></div></article>`).join('') + '</div>')
    else pages = chunks([...students], 22).map((list, index) =>
      heading(`${name}　出席簿（全 15 回）`, `${year}　${index + 1} ページ`) +
      '<table class="attendance"><colgroup><col style="width:11mm"><col style="width:37mm">' + '<col>'.repeat(15) + '<col style="width:16mm"></colgroup><thead><tr><th colspan="2">実施日</th>' + '<th></th>'.repeat(16) +
      '</tr><tr><th>写真</th><th>学籍番号・氏名</th>' +
      Array.from({ length: 15 }, (_, i) => `<th>${i + 1}</th>`).join('') + '<th>計／備考</th></tr></thead><tbody>' +
      list.map(s => `<tr><td>${img(photos[s.id])}</td><td>${html(s.number)}<br><b>${html(s.name)}</b></td>${'<td></td>'.repeat(16)}</tr>`).join('') + '</tbody></table>')
  } else if (request.kind === 'teacher-pdf') {
    if (!data.teachers.length) throw new Error('出力する教員を登録してください。')
    pages = data.teachers.map(t => heading(`${t.name} 先生　担当時間割確認票`, year) +
      TERMS.map(term => `<h2>${TERM_NAMES[term]}</h2><table class="teacher"><thead><tr><th>時限</th>${DAYS.slice(0, 6).map(day => `<th>${dayText(day)}曜</th>`).join('')}</tr></thead><tbody>` +
        data.periods.filter(p => p.teaching).map(p => `<tr><th>${html(p.label)}<br>${html(p.start)}–${html(p.end)}</th>` +
          DAYS.slice(0, 6).map(day => '<td>' + data.entries.filter(e => e.term === term && e.day === day &&
            periodBlock(data.periods, e.period, e.length).some(slot => slot.id === p.id) && teacherIds(data, e.sectionId).includes(t.id))
            .map(e => `${html(sectionName(data, e.sectionId))}<br>${html(roomText(data, e.roomIds))}`).join('<hr>') + '</td>').join('') + '</tr>').join('') +
        '</tbody></table>').join('') + '<p class="line">確認・修正事項</p>')
  } else if (request.kind === 'zemi-pdf') {
    const g = data.groups.find(g => g.id === request.groupId)
    const month = new Map<string, string[]>()
    for (let date = request.start; date <= request.end; date = shiftDate(date, 1)) {
      const key = date.slice(0, 7)
      month.set(key, [...(month.get(key) ?? []), date])
    }
    pages = [...month].map(([label, dates]) => heading(`${g?.name ?? ''}　個別指導スケジュール`, label) +
      '<table class="zemi"><thead><tr><th>日付</th><th>備考</th>' + data.periods.map(p =>
        `<th>${html(p.label)}<br>${html(p.start)}–${html(p.end)}</th>`).join('') + '</tr></thead><tbody>' +
      dates.map(date => {
        const day = dateDay(date)
        const o = data.overrides.find(x => x.groupId === request.groupId && x.date === date)
        const spans = [
          ...zemiClasses(data, request.groupId, request.term, date).map(e => ({
            block: periodBlock(data.periods, e.period, e.length), label: e.title + '（授業担当）', css: 'lesson' })),
          ...(!o?.holiday ? data.zemi.filter(x => x.groupId === request.groupId && x.date === date) : []).map(e => ({
            block: zemiBlock(data, e), label: e.label || data.students.filter(s => e.studentIds.includes(s.id)).map(s => s.name).join('・'),
            css: e.type === 'student' ? 'student' : 'muted',
          })),
        ]
        let cells = ''
        const covered = new Set<number>()
        for (const p of data.periods) {
          if (covered.has(p.id)) continue
          const found = spans.filter(s => s.block.some(x => x.id === p.id))
          const block = found.length === 1 && data.periods.every(q => !found[0].block.includes(q) || !covered.has(q.id)) &&
            !spans.some(s => s !== found[0] && s.block.some(q => found[0].block.includes(q))) ? found[0].block : [p]
          block.forEach(x => covered.add(x.id))
          const css = found[0]?.css ?? (o?.holiday || day === 'sun' || day === 'sat' ? 'muted' : '')
          cells += `<td colspan="${block.length}" class="${css}">${found.map(s => html(s.label)).join(' ／ ')}</td>`
        }
        return `<tr><th>${html(date.slice(5).replace('-', '/'))} ${html(dayText(day))}</th><td>${html(o?.remark || (o?.holiday ? '休講' : ''))}</td>${cells}</tr>`
      }).join('') + '</tbody></table>')
  } else throw new Error('PDF 出力の種類を確認してください。')
  if (!pages.length) throw new Error('出力対象がありません。')
  const style = `
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 9mm; }
    * { box-sizing: border-box; } body { margin:0; font: 10pt "Yu Gothic UI","Meiryo UI","Hiragino Sans",sans-serif; color:#172d3d; }
    section { break-after: page; } section:last-child { break-after: auto; }
    h1 { margin:0; font-size:17pt; } h2 { font-size:11pt; margin:4mm 0 1mm; }
    p { margin: 1.5mm 0; } header { border-bottom: 2px solid #31556d; margin-bottom:4mm; }
    table { width:100%; table-layout:fixed; border-collapse:collapse; }
    td,th { border:1px solid #aebeca; text-align:center; overflow-wrap:anywhere; padding:1mm; line-height:1.15; }
    thead th { background:#e5eef5; } img,.photo { display:inline-block; object-fit:cover; border:1px solid #becad3; background:#eff3f6; }
    .photo { font-size:6pt; display:inline-grid; place-items:center; }
    .attendance { font-size:7.2pt; } .attendance tbody tr { height:10.2mm; break-inside:avoid; }
    .attendance th,.attendance td { padding:.35mm; } .attendance thead tr:first-child th { height:5.5mm; }
    .attendance img,.attendance .photo { width:6.6mm; height:8.8mm; vertical-align:middle; }
    .cards { display:grid; grid-template-columns:1fr 1fr; gap:2mm 3mm; }
    article { height:29mm; border:1px solid #becad3; padding:2mm; display:grid; gap:2mm; grid-template-columns:17mm 1fr; align-items:center; font-size:9pt; }
    article img,article .photo { width:17mm; height:22.67mm; } .line { border-bottom:1px solid #aebeca; padding-bottom:1mm; }
    .teacher { font-size:8pt; } .teacher tbody th { background:#f2f6f8; } .teacher td,.teacher tbody th { height:13mm; }
    .zemi { font-size:6.5pt; } .zemi th:first-child { width:14mm; } .zemi th:nth-child(2) { width:25mm; }
    .zemi td,.zemi th { padding:0.36mm; line-height:1.06; } .zemi tbody tr { height:4.55mm; break-inside:avoid; }
    .lesson { background:#cee9ce; } .student { background:#d8f3f9; } .muted { background:#e2e4e7; }
  `
  return `<!doctype html><html lang="ja"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>${style}</style></head><body>${pages.map(p => `<section>${p}</section>`).join('')}</body></html>`
}
export async function createPdf(data: Data, request: ExportRequest, year: string, photos: PhotoMap) {
  return printPdf(printMarkup(data, request, year, photos))
}

export async function printPdf(markup: string) {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  try {
    await win.loadURL('data:text/html;base64,' + Buffer.from(markup).toString('base64'))
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all(Array.from(document.images, image => image.decode())))')
    return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4' })
  } finally { win.destroy() }
}
