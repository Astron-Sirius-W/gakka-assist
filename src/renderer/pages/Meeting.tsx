import { useState } from 'react'
import { CalendarPlus, Clock, Plus, Trash2, Users } from 'lucide-react'
import { DAYS, TERM_NAMES, dateDay, dayText, id, periodBlock } from '../../shared/model'
import type { Day, Meeting } from '../../shared/model'
import { freeTimes, meetingDay, validate } from '../../shared/validator'
import { Dialog, Empty, Field, Heading, Level, Multi, Pick } from '../components'
import { useStore } from '../store'

export function MeetingPage() {
  const { work, term, commit, notify } = useStore()
  const { data } = work!
  const [required, setRequired] = useState<string[]>([])
  const [optional, setOptional] = useState<string[]>([])
  const [date, setDate] = useState('')
  const [edit, setEdit] = useState<Meeting>()
  const people: [string, string][] = data.teachers.map(t => [t.id, t.name])
  const periods = data.periods.filter(p => p.teaching)
  const meetings = data.meetings.filter(m => m.term === term)
  const issues = validate(data, term)
  const free = freeTimes(data, term, required, optional, date)
  const start = (day: Day = date ? dateDay(date) : 'mon', period = periods[0]?.id ?? 1) =>
    setEdit({ id: id(), term, title: '', day, date: date && day === dateDay(date) ? date : '', period, length: 1, roomId: '', required, optional })
  const patch = (value: Partial<Meeting>) => { if (edit) setEdit({ ...edit, ...value }) }
  return <>
    <Heading title="会議・空き時間" detail={`${TERM_NAMES[term]}の会議と教員の空き時間を確認します。`} actions={
      <button className="primary" onClick={() => start()}><CalendarPlus size={16} />会議を登録</button>} />
    <div className="split-layout">
      <section className="panel padded">
        <div className="section-title"><div><h2>参加者</h2><p>空き時間を調べる教員を選択</p></div><Users size={18} /></div>
        <div className="stack">
          <Field label="必須参加"><Multi options={people} value={required} set={ids => { setRequired(ids); setOptional(optional.filter(x => !ids.includes(x))) }} /></Field>
          <Field label="任意参加"><Multi options={people.filter(([key]) => !required.includes(key))} value={optional} set={setOptional} /></Field>
          <Field label="日付（指定なしは曜日別）"><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        </div>
      </section>
      <section className="panel padded"><div className="section-title"><div><h2>共通の空き時間</h2><p>授業、委員会、会議、昼休みを除外</p></div>
        <div className="inline-wrap"><span className="badge green">必須メンバー全員空き</span><span className="badge amber">一部メンバー空き</span></div>
      </div>
        {!required.length && !optional.length ? <Empty>参加者を選ぶと空き時間を表示します。</Empty> :
          <div className="table-scroll"><table className="availability heatmap"><thead><tr><th>時限</th>
            {DAYS.slice(0, 6).map(day => <th key={day}>{dayText(day)}曜</th>)}</tr></thead>
            <tbody>{periods.map(p => <tr key={p.id}><th>{p.label}</th>{DAYS.slice(0, 6).map(day => {
              const cell = free.find(f => f.day === day && f.period === p.id)!
              if (date && dateDay(date) !== day) return <td key={day}>—</td>
              const total = cell.required + cell.optional
              const level = required.length ? cell.required === required.length ? 'green' : total ? 'amber' : 'gray' :
                cell.optional === optional.length ? 'green' : total ? 'amber' : 'gray'
              return <td key={day}><button className={'heat-' + level} title={data.teachers.filter(t => cell.available.includes(t.id)).map(t => t.name).join('・')}
                onClick={() => start(day, p.id)}><b>{cell.required}/{required.length}</b><small>任意 {cell.optional}/{optional.length}</small></button></td>
            })}</tr>)}</tbody></table></div>}
      </section>
    </div>
    <section className="panel padded below">
      <div className="section-title"><div><h2>登録済みの会議</h2><p>{meetings.length} 件</p></div><button onClick={() => start()}><Plus size={15} />追加</button></div>
      {!meetings.length ? <Empty>この学期に登録された会議はありません。</Empty> :
        <div className="table-scroll"><table className="data-table"><thead><tr><th>会議名</th><th>日付・時限</th><th>教室</th><th>必須 / 任意</th><th>配置チェック</th><th /></tr></thead>
          <tbody>{meetings.map(m => <tr key={m.id}><td><b>{m.title}</b></td><td>{m.date || ('毎週 ' + dayText(meetingDay(m)) + '曜')} {m.period}限</td>
            <td>{data.rooms.find(r => r.id === m.roomId)?.code ?? '—'}</td><td>{m.required.length} 名 / {m.optional.length} 名</td>
            <td>{issues.filter(i => i.entries.includes(m.id)).map(i => <p className="inline-line" key={i.key}><Level level={i.level} />{i.text}</p>)}</td>
            <td><button onClick={() => setEdit(structuredClone(m))}>編集</button></td></tr>)}</tbody></table></div>}
    </section>
    {edit && <Dialog title="会議の登録" close={() => setEdit(undefined)} large submit={async () => {
      if (!edit.title.trim() || !periodBlock(data.periods, edit.period, edit.length).length) { notify('会議名と、昼休みをまたがない時限を指定してください。'); return }
      if (await commit(d => { d.meetings = [...d.meetings.filter(m => m.id !== edit.id), { ...edit, title: edit.title.trim() }] })) setEdit(undefined)
    }} secondary={meetings.some(m => m.id === edit.id) && <button type="button" className="danger" onClick={async () => {
      if (await commit(d => { d.meetings = d.meetings.filter(m => m.id !== edit.id) })) setEdit(undefined)
    }}><Trash2 size={15} />削除</button>}>
      <div className="form-grid">
        <Field label="会議名" wide><input required value={edit.title} onChange={e => patch({ title: e.target.value })} /></Field>
        <Field label="日付（空欄のとき毎週開催）"><input type="date" value={edit.date} onChange={e => patch({ date: e.target.value })} /></Field>
        <Field label="曜日"><Pick value={edit.date ? dateDay(edit.date) : edit.day} set={v => patch({ day: v as Day, date: '' })}
          options={DAYS.map(day => [day, dayText(day) + '曜'])} /></Field>
        <Field label="開始時限"><Pick value={String(edit.period)} set={v => patch({ period: Number(v) })}
          options={periods.map(p => [String(p.id), p.label])} /></Field>
        <Field label="所要コマ"><input type="number" min="1" max="3" value={edit.length} onChange={e => patch({ length: Number(e.target.value) })} /></Field>
        <Field label="教室" wide><Pick value={edit.roomId} set={roomId => patch({ roomId })} options={[[ '', '未設定'], ...data.rooms.map(r => [r.id, r.code + ' ' + r.name] as [string, string])]} /></Field>
        <Field label="必須参加" wide><Multi options={people} value={edit.required} set={ids => patch({ required: ids, optional: edit.optional.filter(x => !ids.includes(x)) })} /></Field>
        <Field label="任意参加" wide><Multi options={people.filter(([key]) => !edit.required.includes(key))} value={edit.optional} set={optional => patch({ optional })} /></Field>
      </div>
      <div className="dialog-checks">{validate({ ...data, meetings: [...data.meetings.filter(m => m.id !== edit.id), edit] }, term)
        .filter(i => i.entries.includes(edit.id)).map(i => <p key={i.key}><Clock size={14} /><Level level={i.level} />{i.text}</p>)}</div>
    </Dialog>}
  </>
}
