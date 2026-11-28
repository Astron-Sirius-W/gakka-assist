import { useState } from 'react'
import { BookOpen, Building2, Check as CheckIcon, ChevronRight, Plus, Save, Trash2, Users } from 'lucide-react'
import { CATEGORIES, DAYS, PHASES, TERM_NAMES, dayText, id, newCourse, newRoom, newSection, newTeacher, removeCourse, sectionName } from '../../shared/model'
import type { Availability, Course, Data, Day, Room, Section, Teacher, TeacherSlot } from '../../shared/model'
import { Check, Confirm, Dialog, Empty, Field, Heading, Multi, Pick, Tabs, parseList } from '../components'
import { useStore } from '../store'
import { BAND_NAMES } from '../../shared/time-bands'
import { TimeBands } from './TimeBands'

const tabs = ['教員・勤務条件', '科目・ペア設定', '教室・設備', '時間帯集中ルール']
const availabilityStates: Availability[] = ['ok', 'prefer_off', 'ng', 'committee']
const availText = { ok: '○ 出講可', prefer_off: '☆ 空き希望', ng: '× 出講不可', committee: '■ 委員会固定' }
const wifiText = { strong: '強', normal: '標準', weak: '弱' }

export function MasterPage() {
  const { masterTab } = useStore()
  return <><Heading title="条件・マスタ" detail="教員、科目、教室の条件は時間割と配置チェックに反映されます。" />
    <Tabs labels={tabs} value={masterTab} set={i => useStore.setState({ masterTab: i })} />
    {masterTab === 0 ? <TeacherMaster /> : masterTab === 1 ? <CourseMaster /> : masterTab === 2 ? <RoomMaster /> : <TimeBands />}
  </>
}
function TeacherMaster() {
  const { work, term, commit, busy, notify } = useStore()
  const d = work!.data
  const [chosen, select] = useState('')
  const [draft, setDraft] = useState<{ row: Teacher; availability: TeacherSlot[] }>()
  const [confirm, setConfirm] = useState(false)
  const current = draft?.row ?? d.teachers.find(t => t.id === chosen) ?? d.teachers[0]
  const slots = draft?.availability ?? d.availability.filter(a => a.teacherId === current?.id)
  const periods = d.periods.filter(p => p.teaching)
  const patch = (values: Partial<Teacher>) => { if (current) setDraft({ row: { ...current, ...values }, availability: slots }) }
  function slotStatus(day: Day, period: number, status: Availability, label: string) {
    if (!current) return
    const same = (a: TeacherSlot) => a.term === term && a.day === day && a.period === period
    const found = slots.find(same)
    setDraft({ row: current, availability: [...slots.filter(a => !same(a)),
      ...(status !== 'ok' || label ? [{ id: found?.id ?? id(), teacherId: current.id, term, day, period, status, label }] : [])] })
  }
  async function save() {
    if (!current?.name.trim()) { notify('氏名を入力してください。'); return }
    if (await commit(data => {
      data.teachers = [...data.teachers.filter(t => t.id !== current.id), { ...current, name: current.name.trim() }]
        .sort((a, b) => d.teachers.findIndex(t => t.id === a.id) - d.teachers.findIndex(t => t.id === b.id))
      data.availability = [...data.availability.filter(a => a.teacherId !== current.id), ...slots]
    })) { select(current.id); setDraft(undefined); notify('教員条件を保存しました。') }
  }
  return <div className="master-layout">
    <section className="panel compact entity-index">
      <div className="panel-head"><div><h2>教員</h2><p>{d.teachers.length} 名</p></div><button className="icon" aria-label="教員を追加" onClick={() => setDraft({ row: newTeacher(), availability: [] })}><Plus size={17} /></button></div>
      {d.teachers.map(t => <button key={t.id} className={'entity-btn' + (current?.id === t.id ? ' selected' : '')}
        onClick={() => { select(t.id); setDraft(undefined) }}><Users size={16} /><span>{t.name}<small>{t.role}</small></span><ChevronRight size={13} /></button>)}
      <button className="entity-btn" onClick={() => setDraft({ row: newTeacher(), availability: [] })}><Plus size={16} />教員を追加</button>
    </section>
    {!current ? <section className="panel"><Empty action={<button className="primary" onClick={() => setDraft({ row: newTeacher(), availability: [] })}>教員を追加</button>}>教員を登録してください。</Empty></section> :
     <section className="panel padded">
      <div className="section-title"><div><h2>{current.name || '新しい教員'}</h2><p>基本情報と出講条件</p></div>
        <button className="primary" disabled={!draft || busy} onClick={() => void save()}><Save size={16} />条件を保存</button></div>
      <div className="form-grid three">
        <Field label="氏名"><input value={current.name} onChange={e => patch({ name: e.target.value })} /></Field>
        <Field label="フリガナ"><input value={current.furigana} onChange={e => patch({ furigana: e.target.value })} /></Field>
        <Field label="教員コード"><input value={current.code} onChange={e => patch({ code: e.target.value })} /></Field>
        <Field label="職名"><input value={current.role} onChange={e => patch({ role: e.target.value })} /></Field>
        <Field label="規定コマ数"><input type="number" min="0" step=".5" value={current.quota} onChange={e => patch({ quota: Math.max(0, Number(e.target.value)) })} /></Field>
        <Field label="出講上限時限"><Pick value={String(current.maxPeriod ?? '')} set={v => patch({ maxPeriod: v ? Number(v) : null })}
          options={[[ '', '制限なし'], ...periods.map(p => [String(p.id), p.label + 'まで'] as [string, string])]} /></Field>
        <Check label="常勤" value={current.fullTime} set={fullTime => patch({ fullTime })} />
        <Check label="1 日の拘束時間を制限" value={current.enforceSpan} set={enforceSpan => patch({ enforceSpan })} />
        <span className="muted check">{d.spanMinutes} 分（年度設定）</span>
        <Field label="出講上限・曜日別例外" wide><div className="inline-wrap">{DAYS.slice(0, 6).map(day => <label className="mini-field" key={day}>
          <span>{dayText(day)}曜</span><Pick label={dayText(day) + '曜日の出講上限'} value={Object.hasOwn(current.maxExceptions, day) ? String(current.maxExceptions[day] ?? '-') : ''}
            options={[[ '', '既定値'], ['-', '制限なし'], ...periods.map(p => [String(p.id), p.label] as [string, string])]}
            set={v => { const maxExceptions = { ...current.maxExceptions }; if (!v) delete maxExceptions[day]; else maxExceptions[day] = v === '-' ? null : Number(v); patch({ maxExceptions }) }} />
        </label>)}</div></Field>
        <Field label="研究日・希望空き曜日" wide><Multi options={DAYS.slice(0, 6).map(day => [day, dayText(day) + '曜'])} value={current.offDays} set={offDays => patch({ offDays: offDays as Day[] })} /></Field>
        <Field label="備考" wide><textarea rows={2} value={current.notes} onChange={e => patch({ notes: e.target.value })} /></Field>
      </div>
      <div className="section-title divider"><div><h3>{TERM_NAMES[term]}の曜日・時限別 出講可否</h3><p>クリックして可否を切り替えます。</p></div></div>
      <div className="inline-wrap legend">{availabilityStates.map(state => <span key={state} className={'badge avail-' + state}>{availText[state]}</span>)}</div>
      <div className="table-scroll"><table className="availability"><thead><tr><th>時限</th>{DAYS.slice(0, 6).map(day => <th key={day}>{dayText(day)}曜</th>)}</tr></thead>
        <tbody>{periods.map(p => <tr key={p.id}><th>{p.label}</th>{DAYS.slice(0, 6).map(day => {
          const existing = slots.find(a => a.day === day && a.period === p.id && a.term === term)
          const status = existing?.status ?? 'ok'
          return <td key={day}><button className={'avail-' + status} type="button"
            onClick={() => slotStatus(day, p.id, availabilityStates[(availabilityStates.indexOf(status) + 1) % availabilityStates.length], existing?.label ?? '')}>{availText[status]}</button>
            {status === 'committee' && <input aria-label={dayText(day) + p.label + 'の委員会名'} placeholder="委員会名" value={existing?.label ?? ''}
              onChange={e => slotStatus(day, p.id, status, e.target.value)} />}</td>
        })}</tr>)}</tbody></table></div>
      {d.teachers.some(t => t.id === current.id) && <div className="section-title divider"><button className="danger" onClick={() => setConfirm(true)}><Trash2 size={15} />教員を削除</button></div>}
    </section>}
    {confirm && current && <Confirm title="教員を削除" message="担当、出講条件、会議の出席者からこの教員を外します。" close={() => setConfirm(false)} apply={async () => {
      if (await commit(data => {
        data.teachers = data.teachers.filter(t => t.id !== current.id)
        data.assignments = data.assignments.filter(a => a.teacherId !== current.id)
        data.availability = data.availability.filter(a => a.teacherId !== current.id)
        data.groups.filter(g => g.teacherId === current.id).forEach(g => { g.teacherId = '' })
        data.meetings.forEach(m => { m.required = m.required.filter(t => t !== current.id); m.optional = m.optional.filter(t => t !== current.id) })
      })) { setConfirm(false); setDraft(undefined); select('') }
    }} />}
  </div>
}

function CourseMaster() {
  const { work, term, commit, notify } = useStore()
  const data = work!.data
  const [filter, setFilter] = useState('')
  const [editor, setEditor] = useState<{ course: Course; sections: Section[] }>()
  const [deleteId, setDelete] = useState('')
  const start = (course?: Course) => {
    const c = course ? structuredClone(course) : newCourse(term)
    setEditor({ course: c, sections: course ? structuredClone(data.sections.filter(s => s.courseId === c.id)) : [newSection(c.id)] })
  }
  const filtered = data.courses.filter(c => (c.term === term || c.term === 'full_year') && c.name.toLowerCase().includes(filter.toLowerCase()))
  return <section className="panel padded">
    <div className="section-title"><div><h2>科目・クラス</h2><p>{TERM_NAMES[term]}・通年　{filtered.length} 科目</p></div>
      <input type="search" placeholder="科目名で絞り込み" aria-label="科目名で絞り込み" onChange={e => setFilter(e.target.value)} value={filter} />
      <button className="primary" onClick={() => start()}><Plus size={16} />科目を追加</button></div>
    {filtered.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>科目名</th><th>区分</th><th>対象</th><th>クラス</th><th>コマ</th><th>必要教室</th><th /></tr></thead>
      <tbody>{filtered.map(c => <tr key={c.id}>
        <td><b>{c.name}</b>{c.inactive ? <span className="badge gray">非開講</span> : c.required && <span className="badge blue">必修</span>}</td>
        <td>{c.category}</td><td>{c.grade ? c.grade + '年' : '共通'}</td><td>{data.sections.filter(s => s.courseId === c.id).map(s => s.suffix || '単独').join(' / ')}</td><td>{c.length}</td><td>{c.roomCount}</td>
        <td><button onClick={() => start(c)}>編集</button></td></tr>)}</tbody></table></div> :
      <Empty action={<button onClick={() => start()}><Plus size={15} />科目を追加</button>}>{filter ? '該当する科目がありません。' : 'この学期の科目が登録されていません。'}</Empty>}
    {editor && <CourseDialog editor={editor} set={setEditor} data={data} close={() => setEditor(undefined)} deleteCourse={() => setDelete(editor.course.id)}
      save={async () => {
        const { course, sections } = editor
        if (!course.name.trim() || !sections.length || new Set(sections.map(s => s.suffix.trim())).size !== sections.length) {
          notify('科目名を入力し、クラス名を重複しないように設定してください。'); return
        }
        if (await commit(d => {
          const old = d.sections.filter(s => s.courseId === course.id)
          const removed = old.filter(s => !sections.some(x => x.id === s.id)).map(s => s.id)
          const courseIndex = d.courses.findIndex(c => c.id === course.id)
          const updated = { ...course, name: course.name.trim() }
          if (courseIndex < 0) d.courses.push(updated); else d.courses[courseIndex] = updated
          d.sections = [...d.sections.filter(s => s.courseId !== course.id), ...sections.map(s => ({ ...s, suffix: s.suffix.trim() }))]
          d.sections.forEach(s => { if (removed.includes(s.pairId)) s.pairId = '' })
          for (const s of sections) {
            const before = old.find(x => x.id === s.id)
            if (before?.pairId && before.pairId !== s.pairId) {
              const other = d.sections.find(x => x.id === before.pairId && x.pairId === s.id)
              if (other) other.pairId = ''
            }
            const other = d.sections.find(x => x.id === s.pairId && x.id !== s.id)
            if (other) {
              const previouslyPaired = d.sections.find(x => x.id === other.pairId && x.pairId === other.id && x.id !== s.id)
              if (previouslyPaired) previouslyPaired.pairId = ''
              other.pairId = s.id
            }
          }
          d.assignments = d.assignments.filter(a => !removed.includes(a.sectionId))
          d.entries = d.entries.filter(e => !removed.includes(e.sectionId))
          d.entries.filter(e => sections.some(s => s.id === e.sectionId)).forEach(e => { e.length = course.length })
        })) { setEditor(undefined); notify('科目を保存しました。') }
      }} />}
    {deleteId && <Confirm title="科目を削除" message="この科目のクラスと担当、時間割の配置も削除します。" close={() => setDelete('')} apply={async () => {
      if (await commit(d => removeCourse(d, deleteId))) { setEditor(undefined); setDelete('') }
    }} />}
  </section>
}

function CourseDialog({ editor, set, data, close, save, deleteCourse }: {
  editor: { course: Course; sections: Section[] }; set: (v: { course: Course; sections: Section[] }) => void
  data: Data; close: () => void; save: () => void; deleteCourse: () => void
}) {
  const { course: c, sections } = editor
  const patch = (values: Partial<Course>) => set({ ...editor, course: { ...c, ...values } })
  const patchSection = (sid: string, values: Partial<Section>) => set({ ...editor, sections: sections.map(s => s.id === sid ? { ...s, ...values } : s) })
  const pairOptions = (s: Section): [string, string][] => [['', 'なし'], ...data.sections.filter(x => x.id !== s.id && x.courseId !== c.id && !x.inactive &&
    data.courses.some(course => course.id === x.courseId && (course.term === c.term || course.term === 'full_year' || c.term === 'full_year')))
    .map(x => [x.id, sectionName(data, x.id)] as [string, string])]
  function split() {
    if (sections.length === 1 && !sections[0].suffix) set({ ...editor, sections: [{ ...sections[0], suffix: 'A' }, ...['B', 'C', 'D'].map(s => newSection(c.id, s))] })
    else set({ ...editor, sections: [...sections, ...['A', 'B', 'C', 'D'].filter(s => !sections.some(x => x.suffix === s)).map(s => newSection(c.id, s))] })
  }
  return <Dialog title={data.courses.some(x => x.id === c.id) ? '科目・クラスを編集' : '科目を追加'} close={close} submit={save} large
    secondary={data.courses.some(x => x.id === c.id) && <button className="danger" type="button" onClick={deleteCourse}><Trash2 size={15} />科目を削除</button>}>
    <div className="form-grid three">
      <Field label="科目名" wide><input value={c.name} onChange={e => patch({ name: e.target.value })} required /></Field>
      <Field label="学期"><Pick options={Object.entries(TERM_NAMES)} value={c.term} set={term => patch({ term: term as Course['term'] })} /></Field>
      <Field label="区分"><Pick options={[...new Set([...CATEGORIES, c.category])].map(x => [x, x])} value={c.category} set={category => patch({ category })} /></Field>
      <Field label="対象学年"><Pick options={[[ '', '共通'], ...[1, 2, 3, 4].map(n => [String(n), n + '年'] as [string, string])]} value={String(c.grade ?? '')} set={v => patch({ grade: v ? Number(v) : null })} /></Field>
      <Field label="連続コマ"><Pick options={[[ '1', '1 コマ'], ['2', '2 コマ']]} value={String(c.length)} set={v => patch({ length: Number(v) })} /></Field>
      <Field label="担当定数"><input type="number" min={0} value={c.teacherCount} onChange={e => patch({ teacherCount: Number(e.target.value) })} /></Field>
      <Field label="必要教室数"><input type="number" min={1} value={c.roomCount} onChange={e => patch({ roomCount: Number(e.target.value) })} /></Field>
      <Field label="配置ステップ"><Pick options={PHASES.map((p, i) => [String(i + 1), `${i + 1}　${p}`])} value={String(c.phase)} set={v => patch({ phase: Number(v) })} /></Field>
      <Field label="科目の希望時間帯"><Pick options={[[ 'any', '指定なし'], ['morning', BAND_NAMES.morning], ['afternoon', BAND_NAMES.afternoon]]}
        value={c.preferredBand ?? 'any'} set={v => patch({ preferredBand: v as Course['preferredBand'] })} /></Field>
      <div className="inline-wrap wide">
        <Check label="必修" value={c.required} set={required => patch({ required })} /><Check label="非開講" value={c.inactive} set={inactive => patch({ inactive })} />
        <Check label="遮光が必要" value={c.blackout} set={blackout => patch({ blackout })} /><Check label="PC が必要" value={c.pc} set={pc => patch({ pc })} />
        <Check label="Wi-Fi の弱い教室を避ける" value={c.weakWifi} set={weakWifi => patch({ weakWifi })} />
      </div>
      <Field label="希望教室" wide><Multi options={data.rooms.map(r => [r.id, r.code])} value={c.preferredRooms} set={preferredRooms => patch({ preferredRooms })} /></Field>
      <Field label="教室の希望・備考" wide><textarea rows={2} value={c.roomNotes ?? ''} onChange={e => patch({ roomNotes: e.target.value })} /></Field>
      <Field label="タグ（読点区切り）" wide><TagInput values={c.tags} update={tags => patch({ tags })} /></Field>
    </div>
    <div className="section-title divider"><div><h3>クラス分け・同時開講・表裏ペア</h3></div>
      <button type="button" onClick={split}><BookOpen size={15} />A/B/C/D に分ける</button>
      <button type="button" onClick={() => set({ ...editor, sections: [...sections, newSection(c.id, 'クラス' + (sections.length + 1))] })}><Plus size={15} />追加</button></div>
    <div className="section-edit-list">{sections.map(s => <div className="section-edit-row" key={s.id}>
      <Field label="クラス名"><input value={s.suffix} placeholder="なし" onChange={e => patchSection(s.id, { suffix: e.target.value })} /></Field>
      <Field label="同時開講グループ"><input value={s.sync} placeholder="同じ名前で連動" onChange={e => patchSection(s.id, { sync: e.target.value })} /></Field>
      <Field label="表裏の相手"><Pick options={pairOptions(s)} value={s.pairId} set={pairId => patchSection(s.id, { pairId })} /></Field>
      <Field label="クラス担当定数"><input type="number" min={0} value={s.teacherCount ?? ''} placeholder={String(c.teacherCount)} onChange={e => patchSection(s.id, { teacherCount: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
      <div><Check label="固定" value={s.locked} set={locked => patchSection(s.id, { locked })} />
        <Check label="非開講" value={!!s.inactive} set={inactive => patchSection(s.id, { inactive })} /></div>
      <button type="button" className="icon danger" disabled={sections.length === 1} aria-label="クラスを削除" onClick={() => set({ ...editor, sections: sections.filter(x => x.id !== s.id) })}><Trash2 size={14} /></button>
    </div>)}</div>
  </Dialog>
}

export function TagInput({ values, update }: { values: string[]; update: (v: string[]) => void }) {
  const [text, setText] = useState(values.join('、'))
  return <input value={text} onChange={e => { setText(e.target.value); update(parseList(e.target.value)) }} />
}
function RoomMaster() {
  const { work, commit, notify } = useStore()
  const d = work!.data
  const [edit, setEdit] = useState<Room>()
  const [remove, setRemove] = useState<Room>()
  const patch = (value: Partial<Room>) => { if (edit) setEdit({ ...edit, ...value }) }
  return <section className="panel padded">
    <div className="section-title"><div><h2>教室・設備一覧</h2><p>{d.rooms.length} 室</p></div>
      <button className="primary" onClick={() => setEdit(newRoom())}><Plus size={16} />教室を追加</button></div>
    {!d.rooms.length && <Empty>教室を追加し、設備と隣接教室を設定してください。</Empty>}
    <div className="room-grid">{d.rooms.map(r => <article className="room-card" key={r.id}><div className="section-title"><span className="module-icon"><Building2 size={19} /></span>
      <div><h3>{r.code}</h3><p>{r.name || (r.floor ? r.floor + ' 階' : '教室')}</p></div><button onClick={() => setEdit(structuredClone(r))}>編集</button></div>
      <div className="inline-wrap"><span className="badge gray">定員 {r.capacity} 人</span><span className={'badge ' + (r.wifi === 'weak' ? 'amber' : 'blue')}>Wi-Fi {wifiText[r.wifi]}</span></div>
      <p className="room-equipment">{[[r.projector, '投影'], [r.blackout, '遮光'], [r.pc, 'PC']].map(([enabled, name]) =>
        <span key={String(name)} className={enabled ? '' : 'muted'}>{enabled ? <CheckIcon size={14} /> : '—'} {name}</span>)}</p>
      <small>隣接　{d.rooms.filter(q => r.adjacent.includes(q.id) || q.adjacent.includes(r.id)).map(q => q.code).join('・') || '未設定'}</small>
    </article>)}</div>
    {edit && <Dialog title="教室・設備を編集" close={() => setEdit(undefined)} submit={async () => {
      if (!edit.code.trim() || d.rooms.some(r => r.id !== edit.id && r.code === edit.code.trim())) { notify('重複しない教室番号を入力してください。'); return }
      if (await commit(data => {
        data.rooms = data.rooms.some(r => r.id === edit.id) ? data.rooms.map(r => r.id === edit.id ? { ...edit, code: edit.code.trim() } : r) :
          [...data.rooms, { ...edit, code: edit.code.trim() }]
        data.rooms.filter(r => r.id !== edit.id).forEach(r => {
          r.adjacent = edit.adjacent.includes(r.id) ? [...new Set([...r.adjacent, edit.id])] : r.adjacent.filter(x => x !== edit.id)
        })
      })) setEdit(undefined)
    }} secondary={d.rooms.some(r => r.id === edit.id) && <button type="button" className="danger" onClick={() => setRemove(edit)}><Trash2 size={15} />教室を削除</button>}>
      <div className="form-grid">
        <Field label="教室番号"><input required value={edit.code} onChange={e => patch({ code: e.target.value })} /></Field>
        <Field label="教室名"><input value={edit.name} onChange={e => patch({ name: e.target.value })} /></Field>
        <Field label="階数"><input type="number" value={edit.floor} onChange={e => patch({ floor: Number(e.target.value) })} /></Field>
        <Field label="定員"><input type="number" min={0} value={edit.capacity} onChange={e => patch({ capacity: Number(e.target.value) })} /></Field>
        <Field label="Wi-Fi 強度"><Pick options={Object.entries(wifiText)} value={edit.wifi} set={wifi => patch({ wifi: wifi as Room['wifi'] })} /></Field>
        <div className="inline-wrap wide"><Check label="プロジェクター" value={edit.projector} set={projector => patch({ projector })} />
          <Check label="遮光" value={edit.blackout} set={blackout => patch({ blackout })} /><Check label="PC" value={edit.pc} set={pc => patch({ pc })} /></div>
        <Field label="隣接教室" wide><Multi options={d.rooms.filter(r => r.id !== edit.id).map(r => [r.id, r.code])} value={edit.adjacent} set={adjacent => patch({ adjacent })} /></Field>
        <Field label="備考" wide><textarea rows={2} value={edit.notes} onChange={e => patch({ notes: e.target.value })} /></Field>
      </div>
    </Dialog>}
    {remove && <Confirm title="教室を削除" message="授業・会議や科目の希望、隣接教室の登録からこの教室を外します。" close={() => setRemove(undefined)} apply={async () => {
      if (await commit(data => {
        data.rooms = data.rooms.filter(r => r.id !== remove.id)
        data.rooms.forEach(r => { r.adjacent = r.adjacent.filter(x => x !== remove.id) })
        data.entries.forEach(e => { e.roomIds = e.roomIds.filter(x => x !== remove.id) })
        data.courses.forEach(c => { c.preferredRooms = c.preferredRooms.filter(x => x !== remove.id) })
        data.meetings.filter(m => m.roomId === remove.id).forEach(m => { m.roomId = '' })
      })) { setRemove(undefined); setEdit(undefined) }
    }} />}
  </section>
}
