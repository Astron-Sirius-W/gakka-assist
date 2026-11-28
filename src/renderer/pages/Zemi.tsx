import { useState } from 'react'
import { Check as CheckIcon, ChevronLeft, ChevronRight, ClipboardPaste, File, FileSpreadsheet, FileText, FolderOpen,
  GraduationCap, Paperclip, Plus, Sparkles, Trash2, Users } from 'lucide-react'
import { MILESTONES, TERM_NAMES, dateDay, dayText, gradeLabel, id, newStudent, periodBlock, zemiStudents } from '../../shared/model'
import type { Data, Day, DayOverride, Group, Milestone, Student, StudentFile, ZemiEntry } from '../../shared/model'
import { planZemi, shiftDate, submissionStatus, termStart, zemiBlock, zemiClasses } from '../../shared/zemi'
import { Check, Confirm, Dialog, Empty, Field, Heading, Multi, Pick, Tabs } from '../components'
import { useStore } from '../store'
import { intervalNames, Photo, StudentEditor, usePhotos } from './Roster'
import { RosterPaste } from './RosterPaste'

const tabs = ['個別指導スケジュール', '研究ファイル・タイムライン']
const types = { student: '学生との面談', admin: '庶務', custom: 'その他' }
const fileStates = { pending: '未提出', submitted: '提出済', reviewed: '確認済' }

export function ZemiPage() {
  const { work, term, commit, notify } = useStore()
  const { data } = work!
  const [tab, setTab] = useState(0)
  const [groupId, setGroup] = useState('')
  const [edit, setEdit] = useState<Group>()
  const [remove, setRemove] = useState(false)
  const group = data.groups.find(g => g.id === groupId) ?? data.groups[0]
  const students = group ? zemiStudents(data, group.id) : []
  const newGroup = () => setEdit({ id: id(), name: '', teacherId: data.teachers[0]?.id ?? '', photoDir: '' })
  return <>
    <Heading title="研究室管理" detail="個別指導の予定と研究ファイルを管理します。" actions={<>
      {group && <button onClick={() => setEdit(structuredClone(group))}>研究室を編集</button>}
      <button className="primary" onClick={newGroup}><Plus size={16} />研究室を追加</button></>} />
    <div className="zemi-toolbar"><Tabs labels={tabs} value={tab} set={setTab} /><div className="spacer" />
      {group && <Pick label="対象研究室" options={data.groups.map(g => [g.id, g.name + '　' + (data.teachers.find(t => t.id === g.teacherId)?.name ?? '')])} value={group.id} set={setGroup} />}
    </div>
    {!group ? <section className="panel"><Empty action={<button className="primary" onClick={newGroup}>研究室を追加</button>}>研究室を登録してください。</Empty></section> :
      tab === 0 ? <Schedule key={group.id + term} group={group} students={students} /> :
        <Timeline key={group.id} group={group} students={students} />}
    {edit && !remove && <Dialog title="研究室の基本情報" close={() => setEdit(undefined)} submit={async () => {
      if (!edit.name.trim()) { notify('研究室名を入力してください。'); return }
      if (await commit(d => {
        const old = d.groups.find(g => g.id === edit.id)
        if (old) Object.assign(old, edit, { name: edit.name.trim() })
        else {
          d.groups.push({ ...edit, name: edit.name.trim() })
          MILESTONES.forEach((label, order) => d.milestones.push({ id: id(), groupId: edit.id, order, label, due: '' }))
        }
      })) { setGroup(edit.id); setEdit(undefined) }
    }} secondary={data.groups.some(g => g.id === edit.id) && <button type="button" className="danger" onClick={() => setRemove(true)}><Trash2 size={15} />研究室を削除</button>}>
      <div className="form-grid"><Field label="研究室名" wide><input required value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="担当教員" wide><Pick options={[[ '', '未設定'], ...data.teachers.map(t => [t.id, t.name] as [string, string])]} value={edit.teacherId}
          set={teacherId => setEdit({ ...edit, teacherId })} /></Field></div>
    </Dialog>}
    {edit && remove && <Confirm title="研究室を削除" message="個別指導、休日設定、研究ファイルの登録を削除します。学生は未所属になります。" close={() => setRemove(false)} apply={async () => {
      if (await commit(d => {
        const milestones = d.milestones.filter(m => m.groupId === edit.id).map(m => m.id)
        d.groups = d.groups.filter(g => g.id !== edit.id)
        d.overrides = d.overrides.filter(o => o.groupId !== edit.id)
        d.zemi = d.zemi.filter(z => z.groupId !== edit.id)
        d.milestones = d.milestones.filter(m => m.groupId !== edit.id)
        d.files = d.files.filter(f => !milestones.includes(f.milestoneId))
        d.students.filter(s => s.groupId === edit.id).forEach(s => { s.groupId = '' })
      })) { setEdit(undefined); setRemove(false); setGroup('') }
    }} />}
  </>
}

function Schedule({ group, students }: { group: Group; students: Student[] }) {
  const { work, term, commit, export: exportBook, notify } = useStore()
  const { data, year } = work!
  const firstDate = termStart(year.id, term)
  const [month, setMonth] = useState(firstDate.slice(0, 7))
  const [selectedStudents, setSelected] = useState<string[]>([])
  const [edit, setEdit] = useState<ZemiEntry>()
  const [dayEdit, setDayEdit] = useState<DayOverride>()
  const [startDate, setStartDate] = useState(firstDate)
  const [confirm, setConfirm] = useState(false)
  const [draft, setDraft] = useState<ReturnType<typeof planZemi>>()
  const [target, setTarget] = useState('')
  const [manageStudents, setManageStudents] = useState(false)
  const [paste, setPaste] = useState(false)
  const [student, setStudent] = useState<Student>()
  const start = month + '-01'
  const date = new Date(start + 'T12:00:00Z')
  const nextMonth = (shift: number) => { const date = new Date(start + 'T12:00:00Z'); date.setUTCMonth(date.getUTCMonth() + shift); return date.toISOString().slice(0, 7) }
  const end = shiftDate(nextMonth(1) + '-01', -1)
  const dates = Array.from({ length: Number(end.slice(-2)) }, (_, i) => shiftDate(start, i))
  const byStudent = (id: string) => students.find(s => s.id === id)
  const appointments = data.zemi.filter(z => z.groupId === group.id)
  const editAppointment = (date: string, period: number, chosen = selectedStudents) =>
    setEdit({ id: id(), groupId: group.id, date, period, length: Math.max(1, ...chosen.map(s => byStudent(s)?.length ?? 1)),
      type: chosen.length ? 'student' : 'custom', studentIds: chosen, label: '' })
  const show = (e: ZemiEntry) => e.label || e.studentIds.map(s => byStudent(s)?.name).filter(Boolean).join('・') || types[e.type]
  const editDay = (date: string) => setDayEdit(structuredClone(data.overrides.find(o => o.date === date && o.groupId === group.id) ??
    { id: id(), groupId: group.id, date, holiday: false, remark: '' }))
  const dragKind = 'application/x-gakka-zemi'
  return <>
    <div className="section-title zemi-actions"><div><h2>{group.name}・個別指導</h2><p>{TERM_NAMES[term]}</p></div>
      <button onClick={() => setManageStudents(true)}><Users size={15} />学生と面談頻度を編集</button>
      <button onClick={() => { setDraft(undefined); setConfirm(true) }}><Sparkles size={15} />半期分を仮配置</button>
      <button onClick={() => void exportBook({ kind: 'zemi-xlsx', groupId: group.id, term, start, end })}><FileSpreadsheet size={15} />この月の Excel</button>
      <button onClick={() => void exportBook({ kind: 'zemi-pdf', groupId: group.id, term, start, end })}><FileText size={15} />この月の A4 PDF</button>
      <button onClick={() => { if (startDate) void exportBook({ kind: 'zemi-xlsx', groupId: group.id, term, start: startDate, end: shiftDate(startDate, 104) }) }}>半期の Excel</button>
    </div>
    <div className="zemi-layout">
      <section className="panel compact pool">
        <div className="panel-head"><div><h2>学生・希望枠</h2><p>選択またはドラッグして配置</p></div><span className="count">{students.length}</span></div>
        <div className="pool-list">{students.map(s => <button key={s.id} className={'pool-item' + (selectedStudents.includes(s.id) ? ' selected' : '')}
          draggable onDragStart={evt => { evt.dataTransfer.setData(dragKind, JSON.stringify({ ids: selectedStudents.includes(s.id) ? selectedStudents : [s.id] })); evt.dataTransfer.effectAllowed = 'move' }}
          onClick={() => setSelected(selectedStudents.includes(s.id) ? selectedStudents.filter(x => x !== s.id) : [...selectedStudents, s.id])}>
          <GraduationCap size={16} /><span>{s.name}<small>{gradeLabel(s.grade)}　{s.length}コマ　{s.preferred.map(p => dayText(p.day) + p.period).join(' / ') || '希望未設定'}</small>
            {(s.meetingInterval ?? 1) > 1 && <span className="badge blue">{s.meetingInterval === 2 ? '隔週' : intervalNames[s.meetingInterval!]}</span>}</span>
        </button>)}
        {!students.length && <p className="note muted">「学生と面談頻度を編集」から学生を登録できます。</p>}</div>
      </section>
      <section className="panel">
        <div className="section-title panel-pad"><div className="inline-wrap">
          <button className="icon" aria-label="前の月" onClick={() => setMonth(nextMonth(-1))}><ChevronLeft size={17} /></button>
          <h2>{date.getUTCFullYear()} 年 {date.getUTCMonth() + 1} 月</h2>
          <button className="icon" aria-label="次の月" onClick={() => setMonth(nextMonth(1))}><ChevronRight size={17} /></button>
          <input aria-label="表示する月" type="month" value={month} onChange={e => { if (e.target.value) setMonth(e.target.value) }} /></div>
          <div className="inline-wrap"><span className="badge green">授業担当</span><span className="badge blue">面談</span><span className="badge gray">休講・休日</span></div>
        </div>
        <div className="table-scroll zemi-scroll wide-scroll" tabIndex={0} aria-label="個別指導カレンダーをスクロール"><table className="zemi-calendar">
          <thead><tr><th>日付</th><th>備考・休講</th>{data.periods.map(p => <th key={p.id}>{p.label}<small>{p.start}–{p.end}</small></th>)}</tr></thead>
          <tbody>{dates.map(date => {
            const day = dateDay(date)
            const rowOverride = data.overrides.find(o => o.groupId === group.id && o.date === date)
            const lectures = zemiClasses(data, group.id, term, date)
            const off = !!rowOverride?.holiday
            return <tr className={off || ['sun', 'sat'].includes(day) ? 'off-day' : ''} key={date}>
              <th className={day === 'sun' ? 'sunday' : day === 'sat' ? 'saturday' : ''}>{date.slice(5).replace('-', '/')} <b>{dayText(day)}</b></th>
              <td><button className="day-note" onClick={() => editDay(date)}>{rowOverride?.remark || (off ? '休講' : '—')}</button></td>
              {data.periods.map(p => {
                const key = date + p.id
                const l = lectures.filter(e => periodBlock(data.periods, e.period, e.length).some(q => p.id === q.id))
                const matches = appointments.filter(e => e.date === date && zemiBlock(data, e).some(q => q.id === p.id))
                return <td key={p.id} className={target === key ? 'drop-target' : ''} onDragOver={e => {
                  if (e.dataTransfer.types.includes(dragKind)) { e.preventDefault(); setTarget(key) }
                }} onDragLeave={() => setTarget('')} onDrop={e => {
                  e.preventDefault(); setTarget('')
                  try {
                    const src = JSON.parse(e.dataTransfer.getData(dragKind)) as { ids?: string[]; appointment?: string }
                    const moving = appointments.find(a => a.id === src.appointment)
                    if (moving) setEdit({ ...moving, date, period: p.id })
                    else if (src.ids?.every(id => !!byStudent(id))) editAppointment(date, p.id, src.ids)
                  } catch { return }
                }}>
                  {off ? null : l.map(e => <div className="zemi-slot z-lesson" key={e.id}>{e.period === p.id ? '' : '↳ '}{e.title}</div>)}
                  {off ? null : matches.map(e => <button className={'zemi-slot z-' + e.type} key={e.id} onClick={() => setEdit(structuredClone(e))}
                    draggable onDragStart={evt => { evt.dataTransfer.setData(dragKind, JSON.stringify({ appointment: e.id })); evt.dataTransfer.effectAllowed = 'move' }}>
                    {e.period === p.id ? '' : '↳ '}{show(e)}</button>)}
                  {!matches.length && !l.length && !off && <button className="zemi-add" aria-label={date + ' ' + p.label + 'の予定を追加'}
                    onClick={() => editAppointment(date, p.id)}><Plus size={14} /></button>}
                </td>
              })}
            </tr>
          })}</tbody>
        </table></div>
      </section>
    </div>
    {confirm && <Dialog title="半期分の個別指導を仮配置" close={() => setConfirm(false)} label={draft ? 'この仮配置を保存' : '仮配置を確認'} submit={async () => {
      if (!startDate) { notify('開始日を入力してください。'); return }
      if (!draft) { setDraft(planZemi(data, group.id, term, startDate)); return }
      if (await commit(d => { d.zemi.push(...draft.planned) })) { setMonth(startDate.slice(0, 7)); setConfirm(false); notify(`${draft.planned.length} 件を保存しました。`) }
    }}>
      <Field label="15 週の開始日"><input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); setDraft(undefined) }} /></Field>
      <p className="muted">学生の希望枠を使い、授業や登録済みの休講日・面談を避けます。</p>
      {draft && <><p><b>{draft.planned.length} 件を仮配置</b>　未配置 {draft.skipped} 件</p>
        <ul className="simple-notes">{draft.planned.slice(0, 24).map(a => <li key={a.id}>{a.date} {data.periods.find(p => p.id === a.period)?.label}　{show(a)}</li>)}</ul></>}
    </Dialog>}
    {dayEdit && <Dialog title={dayEdit.date + ' の備考・休講'} close={() => setDayEdit(undefined)} submit={async () => {
      if (await commit(d => { d.overrides = [...d.overrides.filter(o => o.id !== dayEdit.id), dayEdit] })) setDayEdit(undefined)
    }}>
      <div className="stack"><Check label="休日・祝日・休講として行を灰色にする" value={dayEdit.holiday} set={holiday => setDayEdit({ ...dayEdit, holiday })} />
        <Field label="備考"><input value={dayEdit.remark} placeholder="祝日、行事、休講理由など" onChange={e => setDayEdit({ ...dayEdit, remark: e.target.value })} /></Field></div>
    </Dialog>}
    {edit && <AppointmentDialog edit={edit} set={setEdit} close={() => setEdit(undefined)} group={group} students={students} />}
    {manageStudents && !student && !paste && <Dialog title="研究室所属の学生と面談頻度" close={() => setManageStudents(false)} large
      secondary={<><button type="button" onClick={() => setStudent(newStudent(group.id))}><Plus size={15} />学生を追加</button>
        <button type="button" onClick={() => setPaste(true)}><ClipboardPaste size={15} />Excel から貼り付け</button></>}>
      <div className="table-scroll import-preview"><table className="data-table"><thead><tr><th>学籍番号</th><th>氏名</th><th>学年</th><th>面談頻度</th><th /></tr></thead>
        <tbody>{data.students.filter(s => s.groupId === group.id || !s.groupId).map(s => <tr key={s.id}>
          <td>{s.number}</td><td>{s.name}{s.archived ? '（アーカイブ）' : !s.groupId ? '（未所属）' : ''}</td><td>{gradeLabel(s.grade)}</td>
          <td>{intervalNames[s.meetingInterval ?? 1]}{(s.meetingInterval ?? 1) > 1 && `・第${s.meetingStartWeek ?? 1}週から`}</td>
          <td><button type="button" onClick={() => setStudent(s)}>編集</button></td>
        </tr>)}</tbody></table></div>
    </Dialog>}
    {student && <StudentEditor initial={student} target={{ kind: 'zemi', id: group.id }} close={() => setStudent(undefined)} />}
    {paste && <RosterPaste target={{ kind: 'zemi', id: group.id }} close={() => setPaste(false)} />}
  </>
}

function AppointmentDialog({ edit, set, close, group, students }: { edit: ZemiEntry; set: (x: ZemiEntry) => void; close: () => void; group: Group; students: Student[] }) {
  const { work, term, commit, notify } = useStore()
  const { data } = work!
  const patch = (value: Partial<ZemiEntry>) => set({ ...edit, ...value })
  const block = zemiBlock(data, edit)
  const occupied = [
    ...zemiClasses(data, group.id, term, edit.date).flatMap(e => periodBlock(data.periods, e.period, e.length)),
    ...data.zemi.filter(e => e.groupId === group.id && e.date === edit.date && e.id !== edit.id).flatMap(e => zemiBlock(data, e)),
  ]
  const conflict = occupied.some(p => block.some(q => q.id === p.id))
  const holiday = data.overrides.some(o => o.groupId === group.id && o.date === edit.date && o.holiday)
  return <Dialog title="個別指導の予定を編集" close={close} submit={async () => {
    if (!edit.date || !block.length || edit.type === 'student' && !edit.studentIds.length || edit.type !== 'student' && !edit.label.trim()) {
      notify('種別、予定名または対象学生と、有効な時限を指定してください。'); return
    }
    if (await commit(d => { d.zemi = [...d.zemi.filter(x => x.id !== edit.id), edit] })) close()
  }} secondary={data.zemi.some(e => e.id === edit.id) && <button className="danger" type="button" onClick={async () => {
    if (await commit(d => { d.zemi = d.zemi.filter(z => z.id !== edit.id) })) close()
  }}><Trash2 size={15} />削除</button>}>
    <div className="form-grid">
      <Field label="日付"><input type="date" required value={edit.date} onChange={e => patch({ date: e.target.value })} /></Field>
      <Field label="種別"><Pick options={Object.entries(types)} value={edit.type} set={v => patch({ type: v as ZemiEntry['type'], studentIds: v === 'student' ? edit.studentIds : [] })} /></Field>
      <Field label="開始時限"><Pick options={data.periods.map(p => [String(p.id), p.label])} value={String(edit.period)} set={v => patch({ period: Number(v) })} /></Field>
      <Field label="コマ数"><Pick options={[[ '1', '1 コマ'], ['2', '2 コマ連続']]} value={String(edit.length)} set={v => patch({ length: Number(v) })} /></Field>
      <Field label="表示名" wide><input placeholder={edit.type === 'student' ? '空欄の場合は学生名を表示' : '例：研究室の準備'} value={edit.label} onChange={e => patch({ label: e.target.value })} /></Field>
      {edit.type === 'student' && <Field label="対象学生（複数選択可）" wide><Multi options={students.map(s => [s.id, s.name])} value={edit.studentIds} set={studentIds => patch({ studentIds })} /></Field>}
    </div>
    {(conflict || holiday || !block.length) && <p className="dialog-checks warning-text">
      {!block.length ? '連続コマが昼休みまたは時間外にかかっています。' : holiday ? '休講日の予定は休講指定を外すまで表に表示されません。' : '授業または別の予定と重複しています。'}</p>}
  </Dialog>
}

function Timeline({ group, students }: { group: Group; students: Student[] }) {
  const { work, run, commit, export: exportBook, notify } = useStore()
  const { data, year } = work!
  const { photos } = usePhotos({ kind: 'zemi', id: group.id }, group.photoDir)
  const [selected, select] = useState('')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('current')
  const [draft, setDraft] = useState<Milestone[]>()
  const [edit, setEdit] = useState<StudentFile>()
  const [drag, setDrag] = useState('')
  const matched = students.filter(s => (s.number + s.name + s.furigana).toLowerCase().includes(query.toLowerCase()))
  const student = matched.find(s => s.id === selected) ?? matched[0]
  const milestones = data.milestones.filter(m => m.groupId === group.id).sort((a, b) => a.order - b.order)
  const files = data.files.filter(f => f.studentId === student?.id)
  const fileCount = (s: string) => new Set(data.files.filter(f => f.studentId === s && f.status !== 'pending' &&
    milestones.some(m => m.id === f.milestoneId)).map(f => f.milestoneId)).size
  const fileName = (path: string) => path.split(/[\\/]/).pop() ?? ''
  function attach(milestoneId: string, path: string) {
    if (student && path) setEdit({ id: id(), studentId: student.id, milestoneId, path, name: fileName(path),
      status: 'submitted', memo: '', updated: new Date().toISOString() })
  }
  const reorder = (from: number, to: number) => {
    if (!draft || from < 0 || to < 0 || from === to || to >= draft.length) return
    const next = [...draft]
    next.splice(to, 0, ...next.splice(from, 1)); setDraft(next)
  }
  return <>
    <div className="section-title zemi-actions"><div><h2>研究ファイル・タイムライン</h2><p>{group.name}</p></div>
      <button onClick={() => setDraft(structuredClone(milestones))}>項目・並び順を編集</button>
      <Pick label="提出状況一覧の出力範囲" options={[[ 'current', 'この研究室を出力'], ['all', '全研究室まとめて出力']]} value={scope} set={setScope} />
      <button className="primary" onClick={() => void exportBook({ kind: 'timeline', groupId: scope === 'current' ? group.id : undefined })}
        ><FileSpreadsheet size={16} />提出状況一覧を出力</button></div>
    <div className="timeline-layout">
      <section className="panel compact entity-index"><div className="panel-head"><div><h2>所属学生</h2><p>{students.length} 名</p></div></div>
        <div className="panel-pad"><input type="search" aria-label="学生名や学籍番号で検索" placeholder="氏名・学籍番号で検索" value={query} onChange={e => setQuery(e.target.value)} /></div>
        {matched.map(s => <button className={'entity-btn' + (student?.id === s.id ? ' selected' : '')} key={s.id} onClick={() => select(s.id)}>
          <Photo src={photos[s.id]} /><span>{s.name}<small>{s.number}　提出 {fileCount(s.id)}/{milestones.length}</small></span><ChevronRight size={13} />
        </button>)}
        {!matched.length && <p className="note muted">対象の学生がいません。</p>}
      </section>
      <section className="panel padded">
        {!student ? <Empty>提出状況を確認する学生を選択してください。</Empty> : <>
          <div className="section-title"><Photo src={photos[student.id]} /><div><h2>{student.name}</h2><p>{student.number}　{gradeLabel(student.grade)}</p></div>
            <span className="badge blue">提出 {fileCount(student.id)} / {milestones.length}</span></div>
          {!milestones.length && <Empty>提出項目を追加してください。</Empty>}
          <div className="timeline">{milestones.map(m => {
            const list = files.filter(f => f.milestoneId === m.id)
            const state = submissionStatus(list)
            return <article key={m.id} className={drag === m.id ? 'drop-target' : ''} onDragOver={e => {
              if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(m.id) }
            }} onDragLeave={() => setDrag('')} onDrop={e => {
              e.preventDefault(); setDrag('')
              const file = e.dataTransfer.files[0]
              if (file) attach(m.id, window.api.droppedPath(file))
            }}>
              <div className="timeline-dot">{state === 'reviewed' ? <CheckIcon size={14} /> : <File size={14} />}</div>
              <div className="section-title"><div><h3>{m.label}</h3>{m.due && <p>{m.due}</p>}</div>
                <span className={'badge ' + (state === 'pending' ? 'gray' : state === 'submitted' ? 'blue' : 'green')}>{fileStates[state]}</span>
                <button onClick={async () => { const path = await run(() => window.api.selectFile()); if (path) attach(m.id, path) }}><Paperclip size={15} />ファイルを登録</button>
              </div>
              {!list.length && <p className="drop-space">ファイルをここにドロップ</p>}
              {list.map(f => <div className="file-row" key={f.id}>
                <div><b>{f.name}</b><small>{f.memo || fileStates[f.status]}</small></div>
                <button onClick={() => void run(() => window.api.openFile(year.id, f.id, false))}>開く</button>
                <button className="icon" aria-label="格納先を表示" onClick={() => void run(() => window.api.openFile(year.id, f.id, true))}><FolderOpen size={15} /></button>
                <button onClick={() => setEdit(structuredClone(f))}>編集</button>
              </div>)}
            </article>
          })}</div>
        </>}
      </section>
    </div>
    {draft && <Dialog title="研究ファイルの提出項目を編集" close={() => setDraft(undefined)} large submit={async () => {
      if (draft.some(m => !m.label.trim())) { notify('すべての項目に名前を入力してください。'); return }
      if (await commit(d => {
        const deleted = milestones.filter(m => !draft.some(x => x.id === m.id)).map(m => m.id)
        d.milestones = [...d.milestones.filter(m => m.groupId !== group.id), ...draft.map((m, order) => ({ ...m, order, label: m.label.trim() }))]
        d.files = d.files.filter(f => !deleted.includes(f.milestoneId))
      })) setDraft(undefined)
    }} secondary={<button type="button" onClick={() => setDraft([...draft, { id: id(), groupId: group.id, order: draft.length, label: '', due: '' }])}><Plus size={15} />項目を追加</button>}>
      <p className="muted">項目を削除すると、その項目にひもづくファイルの登録も外れます。</p>
      {draft.map((m, i) => <div className="milestone-edit" key={m.id} onDragOver={e => { if (e.dataTransfer.types.includes('application/x-gakka-milestone')) e.preventDefault() }}
        onDrop={e => { const from = e.dataTransfer.getData('application/x-gakka-milestone'); if (from) { e.preventDefault(); reorder(Number(from), i) } }}>
        <span className="phase-num drag-handle" draggable onDragStart={e => e.dataTransfer.setData('application/x-gakka-milestone', String(i))}>{i + 1}</span>
        <Field label="項目名"><input required value={m.label} onChange={e => setDraft(draft.map(x => x.id === m.id ? { ...x, label: e.target.value } : x))} /></Field>
        <Field label="提出時期の目安"><input value={m.due} onChange={e => setDraft(draft.map(x => x.id === m.id ? { ...x, due: e.target.value } : x))} /></Field>
        <button type="button" className="icon" aria-label="上へ移動" disabled={i === 0} onClick={() => reorder(i, i - 1)}>↑</button>
        <button type="button" className="icon" aria-label="下へ移動" disabled={i + 1 === draft.length} onClick={() => reorder(i, i + 1)}>↓</button>
        <button type="button" className="icon danger" aria-label="項目を削除" onClick={() => setDraft(draft.filter(x => x.id !== m.id))}><Trash2 size={14} /></button>
      </div>)}
    </Dialog>}
    {edit && <Dialog title="研究ファイルの登録" close={() => setEdit(undefined)} submit={async () => {
      if (!edit.name.trim()) return
      if (await commit(d => { d.files = [...d.files.filter(f => f.id !== edit.id), { ...edit, name: edit.name.trim(), updated: new Date().toISOString() }] })) setEdit(undefined)
    }} secondary={files.some(f => f.id === edit.id) && <button type="button" className="danger" onClick={async () => {
      if (await commit(d => { d.files = d.files.filter(f => f.id !== edit.id) })) setEdit(undefined)
    }}><Trash2 size={15} />登録を外す</button>}>
      <div className="form-grid">
        <Field label="表示名" wide><input required value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="ファイルの場所" wide><div className="path-box">{edit.path}</div></Field>
        <button type="button" onClick={async () => {
          const path = await run(() => window.api.selectFile()); if (path) setEdit({ ...edit, path, name: fileName(path) })
        }}><FolderOpen size={15} />ファイルを変更</button>
        <Field label="状態"><Pick options={Object.entries(fileStates)} value={edit.status} set={v => setEdit({ ...edit, status: v as StudentFile['status'] })} /></Field>
        <Field label="指導メモ" wide><textarea rows={3} value={edit.memo} onChange={e => setEdit({ ...edit, memo: e.target.value })} /></Field>
      </div>
    </Dialog>}
  </>
}
