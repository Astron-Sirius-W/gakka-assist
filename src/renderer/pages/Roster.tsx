import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ClipboardCheck, ClipboardPaste, FileSpreadsheet, FileText, FolderOpen, Image, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import { DAYS, dayText, gradeLabel, gradeOptions, id, newRosterStudent, newStudent, rosterDetails, TERM_NAMES } from '../../shared/model'
import type { AttendanceRoster, RosterStudent, RosterTarget, Student } from '../../shared/model'
import type { PhotoMap, RosterBookPreview } from '../../shared/io-types'
import { studentNumberKey } from '../../shared/roster-paste'
import { Check, Confirm, Dialog, Empty, Field, Heading, Pick } from '../components'
import { useStore } from '../store'
import { TagInput } from './Master'
import { RosterPaste } from './RosterPaste'

type Learner = Student | RosterStudent
const targetKey = (target: RosterTarget) => target.kind + ':' + target.id
export const intervalNames = { 1: '毎週（1週ごと）', 2: '2週に1回（隔週）', 3: '3週に1回', 4: '4週に1回' }

export function usePhotos(target: RosterTarget, photoDir: string) {
  const { work } = useStore()
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<{ request: string; photos: PhotoMap }>()
  const request = JSON.stringify([work?.year.id, work?.revision, targetKey(target), photoDir, refresh])
  useEffect(() => {
    let valid = true
    const publish = (photos: PhotoMap) => { if (valid) setResult({ request, photos }) }
    void window.api.photos(work!.year.id, target).then(publish).catch(() => publish({}))
    return () => { valid = false }
  }, [request])
  return { photos: result?.photos ?? {}, loading: result?.request !== request, reload: () => setRefresh(n => n + 1) }
}
export function Photo({ src, alt = '' }: { src?: string; alt?: string }) {
  return src ? <img className="portrait" src={src} alt={alt} /> : <span className="portrait placeholder" aria-label="写真未登録"><Image size={16} /></span>
}

export function RosterPage() {
  const { work, commit, busy } = useStore()
  const { data } = work!
  const [chosen, select] = useState('')
  const [draft, edit] = useState<AttendanceRoster>()
  const [remove, setRemove] = useState(false)
  const zemi = data.groups.map(g => ({ kind: 'zemi' as const, id: g.id, name: g.name }))
  const independent = data.attendanceRosters.map(r => ({ kind: 'roster' as const, id: r.id, name: r.name }))
  const available = [...zemi, ...independent]
  const target = available.find(r => targetKey(r) === chosen) ?? available[0]
  const current = target?.kind === 'roster' ? data.attendanceRosters.find(r => r.id === target.id) : undefined
  const newRoster = () => edit({ id: id(), name: '', photoDir: '', notes: '' })
  return <>
    <Heading title="名簿・出欠表" detail="名簿を選び、写真付きの出欠表を作成します。" actions={<>
      {available.length > 0 && <select aria-label="対象名簿" disabled={busy} value={targetKey(target)} onChange={event => select(event.target.value)}>
        <optgroup label="研究室連携（自動同期）">{zemi.map(r => <option key={r.id} value={targetKey(r)}>{r.name}</option>)}</optgroup>
        <optgroup label="授業・行事用（独立名簿）">{independent.map(r => <option key={r.id} value={targetKey(r)}>{r.name}</option>)}</optgroup>
      </select>}
      {current && <button onClick={() => edit({ ...current })}>名簿を編集</button>}
      <button className="primary" onClick={newRoster}><Plus size={16} />名簿を追加</button>
    </>} />
    {target ? <Attendance target={target} key={targetKey(target)} /> : <section className="panel"><Empty
      action={<button onClick={newRoster}><Plus size={15} />名簿を追加</button>}>授業・行事用の名簿を追加するか、研究室管理で研究室を登録してください。</Empty></section>}
    {draft && !remove && <Dialog title={data.attendanceRosters.some(r => r.id === draft.id) ? '名簿を編集' : '名簿を追加'}
      close={() => edit(undefined)} submit={async () => {
        const name = draft.name.trim()
        if (!name) return
        if (await commit(d => {
          const existing = d.attendanceRosters.find(r => r.id === draft.id)
          if (existing) Object.assign(existing, draft, { name }); else d.attendanceRosters.push({ ...draft, name })
        })) { select(targetKey({ kind: 'roster', id: draft.id })); edit(undefined) }
      }} secondary={data.attendanceRosters.some(r => r.id === draft.id) && <button type="button" className="danger"
        onClick={() => setRemove(true)}><Trash2 size={14} />名簿を削除</button>}>
      <div className="form-grid">
        <Field label="名簿名" wide><input required autoFocus value={draft.name} onChange={event => edit({ ...draft, name: event.target.value })} /></Field>
        <Field label="関連科目" wide><Pick value={draft.courseId ?? ''} set={courseId => edit({ ...draft, courseId: courseId || undefined })}
          options={[[ '', '指定なし'], ...data.courses.map(c => [c.id, c.name + '（' + TERM_NAMES[c.term] + '）'] as [string, string])]} /></Field>
        <Field label="備考" wide><textarea rows={3} value={draft.notes} onChange={event => edit({ ...draft, notes: event.target.value })} /></Field>
      </div>
    </Dialog>}
    {draft && remove && <Confirm title="名簿を削除" close={() => setRemove(false)} message={`「${draft.name}」と登録学生の情報を削除します。`}
      apply={async () => { if (await commit(d => {
        d.attendanceRosters = d.attendanceRosters.filter(r => r.id !== draft.id)
        d.rosterStudents = d.rosterStudents.filter(s => s.rosterId !== draft.id)
      })) { setRemove(false); edit(undefined) } }} />}
  </>
}

function Attendance({ target }: { target: RosterTarget }) {
  const { work, commit, run, busy, export: exportBook } = useStore()
  const { name, students, photoDir } = rosterDetails(work!.data, target)
  const { photos, loading, reload } = usePhotos(target, photoDir)
  const [template, setTemplate] = useState<1 | 2>(1)
  const [page, setPage] = useState(0)
  const [manager, setManager] = useState(false)
  const [paste, setPaste] = useState(false)
  const [book, setBook] = useState<RosterBookPreview>()
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [student, setStudent] = useState<Learner>()
  const pageSize = template === 1 ? 16 : 22
  const total = Math.max(1, Math.ceil(students.length / pageSize))
  const active = Math.min(page, total - 1)
  const selected = students.slice(active * pageSize, (active + 1) * pageSize)
  const unmatched = students.filter(s => !photos[s.id])
  const visible = onlyMissing ? unmatched : students
  async function attachPhoto(s: Learner) {
    const path = await run(() => window.api.selectPhoto(work!.year.id, target))
    if (path) await commit(d => {
      const record = rosterDetails(d, target).students.find(x => x.id === s.id)
      if (record) Object.assign(record, { photoPath: path, photoFilename: '' })
    })
  }
  return <div className="attendance-layout">
    <section className="panel padded attendance-controls">
      <div className="section-title"><span className="module-icon"><ClipboardCheck size={22} /></span><div><h2>A4 写真付き出欠表</h2><p>{name}・{students.length} 名</p></div></div>
      {target.kind === 'zemi' && <p className="badge blue legend">研究室管理と自動同期中</p>}
      <div className="stack">
        <Field label="出力様式"><Pick options={[[ '1', '様式 1　単発・特別行事用'], ['2', '様式 2　通期 15 回用']]} value={String(template)} set={v => { setTemplate(v === '1' ? 1 : 2); setPage(0) }} /></Field>
        <Field label="写真フォルダ"><div className="path-box">{photoDir || 'フォルダ未選択'}</div></Field>
        <div className="inline-wrap" aria-live="polite"><span className={'badge ' + (loading ? 'gray' : unmatched.length ? 'amber' : 'green')}>
          {loading ? '写真を照合中…' : `写真一致 ${students.length - unmatched.length}/${students.length}`}</span>
          {!loading && unmatched.length > 0 && <button className="ghost" onClick={() => { setOnlyMissing(true); setManager(true) }}>未一致 {unmatched.length} 名を確認</button>}</div>
        <button onClick={async () => {
          const dir = await run(() => window.api.selectFolder())
          if (dir) await commit(d => {
            const record = (target.kind === 'zemi' ? d.groups : d.attendanceRosters).find(r => r.id === target.id)
            if (record) record.photoDir = dir
          })
        }}><FolderOpen size={15} />写真フォルダを選択</button>
        <button disabled={!photoDir || loading} onClick={reload}><RefreshCw size={15} />写真を再照合</button>
        <button onClick={() => { setOnlyMissing(false); setManager(true) }}><Users size={15} />学生名簿を編集</button>
        <button onClick={() => setPaste(true)}><ClipboardPaste size={15} />Excel から貼り付け</button>
        <button disabled={busy} onClick={async () => {
          const file = await run(() => window.api.readRosterBook())
          if (file) setBook(file)
        }}><FolderOpen size={15} />Excel ファイルから読込（students.xlsx）</button>
      </div>
      <div className="stack divider">
        <button className="primary" disabled={!students.length} onClick={() => void exportBook({ kind: 'attendance-pdf', target, template })}><FileText size={16} />A4 PDF 出力</button>
        <button disabled={!students.length} onClick={() => void exportBook({ kind: 'attendance-xlsx', target, template })}><FileSpreadsheet size={16} />写真付き Excel 出力</button>
      </div>
    </section>
    <section className="panel print-panel">
      <div className="section-title panel-pad"><div><h2>印刷プレビュー</h2><p>A4 縦</p></div>
        <button className="icon" aria-label="前の用紙" disabled={active === 0} onClick={() => setPage(active - 1)}><ChevronLeft size={16} /></button>
        <span className="muted">{active + 1} / {total}</span><button className="icon" aria-label="次の用紙" disabled={active === total - 1} onClick={() => setPage(active + 1)}><ChevronRight size={16} /></button></div>
      <div className="paper-back"><div className="paper">
        <header><h3>{name}　{template === 1 ? '特別行事 出欠票' : '出席簿（全 15 回）'}</h3><p>{work!.year.label}{template === 1 && '　実施日　　　年　　月　　日'}</p></header>
        {!selected.length ? <Empty>対象の学生を登録してください。</Empty> : template === 1 ?
          <div className="print-cards">{selected.map(s => <div key={s.id} className="print-card"><Photo src={photos[s.id]} alt={s.name} /><div>
            <b>{s.name}</b><small>{s.number}</small><p>□ 出席　□ 遅刻　□ 欠席　□ 公欠</p><div className="printed-line">備考</div>
          </div></div>)}</div> : <table className="print-register"><colgroup><col style={{ width: '6%' }} /><col style={{ width: '19%' }} />
            {Array.from({ length: 15 }, (_, i) => <col key={i} />)}<col style={{ width: '9%' }} /></colgroup>
            <thead><tr><th colSpan={2}>実施日</th>{Array.from({ length: 16 }, (_, i) => <th key={i} />)}</tr>
            <tr><th>写真</th><th>学籍番号・氏名</th>{Array.from({ length: 15 }, (_, i) => <th key={i}>{i + 1}</th>)}<th>計／備考</th></tr></thead>
            <tbody>{selected.map(s => <tr key={s.id}><td><Photo src={photos[s.id]} alt={s.name} /></td><td>{s.number}<br /><b>{s.name}</b></td>
              {Array.from({ length: 16 }, (_, i) => <td key={i} />)}</tr>)}</tbody></table>}
      </div></div>
    </section>
    {manager && !student && !paste && <Dialog title="学生名簿" close={() => setManager(false)} large secondary={<>
      <button type="button" onClick={() => setStudent(target.kind === 'zemi' ? newStudent(target.id) : newRosterStudent(target.id))}><Plus size={15} />学生を追加</button>
      <button type="button" onClick={() => setPaste(true)}><ClipboardPaste size={15} />Excel から貼り付け</button></>}>
      <div className="inline-wrap"><Check label="写真未一致のみ" value={onlyMissing} set={setOnlyMissing} />
        {loading && <span className="muted">照合中…</span>}</div>
      <div className="table-scroll import-preview"><table className="data-table roster-table"><thead><tr><th>写真</th><th>学籍番号</th><th>氏名</th><th>学年</th><th>照合</th><th /></tr></thead><tbody>
        {visible.map(s => {
          const missing = !loading && !photos[s.id]
          return <tr key={s.id} className={missing ? 'unmatched-photo' : undefined}>
            <td><Photo src={photos[s.id]} /></td><td>{s.number}</td><td>{s.name}</td><td>{gradeLabel(s.grade)}</td>
            <td>{missing ? <span className="badge amber">未一致</span> : photos[s.id] ? <span className="badge green">{s.photoPath || s.photoFilename ? '手動指定' : '自動一致'}</span> : '—'}</td>
            <td><div className="inline-wrap"><button type="button" onClick={() => void attachPhoto(s)}><FolderOpen size={14} />写真を選択</button>
              <button type="button" onClick={() => setStudent(s)}>編集</button></div></td>
          </tr>
        })}</tbody></table></div>
      {visible.length === 0 && <p className="muted">{onlyMissing ? '未一致の学生はいません。' : '登録済みの学生はいません。'}</p>}
    </Dialog>}
    {(paste || book) && <RosterPaste target={target} file={book} imported={() => setPage(0)}
      close={() => { setPaste(false); setBook(undefined) }} />}
    {student && <StudentEditor initial={student} target={target} close={() => setStudent(undefined)} />}
  </div>
}

export function StudentEditor({ initial, target, close }: { initial: Learner; target: RosterTarget; close: () => void }) {
  const { work, commit, run, notify } = useStore()
  const { data } = work!
  const [s, edit] = useState(initial)
  const [remove, setRemove] = useState(false)
  const zemi = 'groupId' in s ? s : undefined
  const existing = zemi ? data.students : rosterDetails(data, target).students
  const patch = (value: Partial<Student & RosterStudent>) => edit(prev => ({ ...prev, ...value }))
  const interval = zemi?.meetingInterval ?? 1
  if (remove) return <Confirm title="学生を削除" close={() => setRemove(false)}
    message={`「${s.name}」の${zemi ? '学生情報と、面談・研究ファイルへの登録' : '名簿への登録'}を削除します。`}
    apply={async () => { if (await commit(d => {
      if (!zemi) { d.rosterStudents = d.rosterStudents.filter(x => x.id !== s.id); return }
      d.students = d.students.filter(x => x.id !== s.id)
      d.zemi.forEach(e => { e.studentIds = e.studentIds.filter(x => x !== s.id) })
      d.zemi = d.zemi.filter(e => e.type !== 'student' || e.studentIds.length || e.label)
      d.files = d.files.filter(f => f.studentId !== s.id)
    })) close() }} />
  return <Dialog title="学生情報を編集" close={close} large submit={async () => {
    const number = s.number.trim(), name = s.name.trim()
    if (!number || !name || existing.some(x => x.id !== s.id && studentNumberKey(x.number) === studentNumberKey(number))) {
      notify('学籍番号と氏名を入力し、番号の重複を確認してください。'); return
    }
    if (await commit(d => {
      if ('groupId' in s) d.students = [...d.students.filter(x => x.id !== s.id), { ...s, number, name }]
      else d.rosterStudents = [...d.rosterStudents.filter(x => x.id !== s.id), { ...s, number, name }]
    })) close()
  }} secondary={existing.some(x => x.id === s.id) && <button type="button" className="danger" onClick={() => setRemove(true)}><Trash2 size={14} />削除</button>}>
    <div className="form-grid three">
      <Field label="学籍番号"><input required value={s.number} onChange={e => patch({ number: e.target.value })} /></Field>
      <Field label="氏名"><input required value={s.name} onChange={e => patch({ name: e.target.value })} /></Field>
      <Field label="フリガナ"><input value={s.furigana} onChange={e => patch({ furigana: e.target.value })} /></Field>
      <Field label="学年"><Pick value={s.grade} options={gradeOptions} set={grade => patch({ grade })} /></Field>
      {zemi && <>
        <Field label="所属研究室"><Pick options={[[ '', '未所属'], ...data.groups.map(g => [g.id, g.name] as [string, string])]}
          value={zemi.groupId} set={groupId => patch({ groupId })} /></Field>
        <Field label="面談コマ数"><Pick options={[[ '1', '1 コマ'], ['2', '2 コマ']]} value={String(zemi.length)} set={v => patch({ length: Number(v) })} /></Field>
        <Field label="面談頻度"><Pick options={Object.entries(intervalNames)} value={String(interval)} set={v => {
          const meetingInterval = Number(v) as 1 | 2 | 3 | 4
          patch({ meetingInterval, meetingStartWeek: Math.min(meetingInterval, zemi.meetingStartWeek ?? 1) as 1 | 2 | 3 | 4 })
        }} /></Field>
        <Field label="開始週"><select disabled={interval === 1} value={zemi.meetingStartWeek ?? 1} onChange={e => patch({ meetingStartWeek: Number(e.target.value) as 1 | 2 | 3 | 4 })}>
          {Array.from({ length: interval }, (_, index) => <option value={index + 1} key={index}>第{index + 1}週から</option>)}
        </select></Field>
      </>}
      <Field label="写真（任意指定）" wide>
        {s.photoPath ? <div className="path-box">{s.photoPath}</div> :
          <input value={s.photoFilename} placeholder="空欄は学籍番号または氏名で照合" onChange={e => patch({ photoFilename: e.target.value })} />}
        <div className="inline-wrap"><button type="button" onClick={async () => {
          const path = await run(() => window.api.selectPhoto(work!.year.id, target))
          if (path) patch({ photoPath: path, photoFilename: '' })
        }}><FolderOpen size={14} />写真を選択</button>
          {(s.photoPath || s.photoFilename) && <button type="button" onClick={() => patch({ photoPath: undefined, photoFilename: '' })}>自動照合に戻す</button>}</div>
      </Field>
      <Field label="タグ（読点区切り）" wide><TagInput values={s.tags ?? []} update={tags => patch({ tags })} /></Field>
      {zemi ? <Check label="アーカイブする" value={zemi.archived} set={archived => patch({ archived })} /> :
        'memo' in s && <Field label="備考" wide><textarea rows={3} value={s.memo} onChange={e => patch({ memo: e.target.value })} /></Field>}
    </div>
    {zemi && <><div className="section-title divider"><h3>個別指導の希望枠</h3></div>
      <div className="table-scroll"><table className="availability"><thead><tr><th>時限</th>{DAYS.map(d => <th key={d}>{dayText(d)}曜</th>)}</tr></thead>
        <tbody>{data.periods.map(p => <tr key={p.id}><th>{p.label}</th>{DAYS.map(day => {
          const chosen = zemi.preferred.some(x => x.day === day && x.period === p.id)
          return <td key={day}><button type="button" className={chosen ? 'avail-prefer_off' : 'avail-ok'} onClick={() =>
            patch({ preferred: chosen ? zemi.preferred.filter(x => x.day !== day || x.period !== p.id) : [...zemi.preferred, { day, period: p.id }] })}>
            {chosen ? '希望' : '—'}</button></td>
        })}</tr>)}</tbody></table></div></>}
  </Dialog>
}
