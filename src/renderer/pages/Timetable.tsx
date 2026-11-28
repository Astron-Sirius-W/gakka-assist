import { useEffect, useMemo, useState } from 'react'
import type { DragEvent } from 'react'
import { Archive, CalendarPlus, Check, ChevronDown, ChevronRight, CircleAlert, FileSpreadsheet, FileText, LockKeyhole, Plus, Redo2,
  Sparkles, Undo2, UnlockKeyhole } from 'lucide-react'
import { CATEGORIES, DAYS, PHASES, TERM_NAMES, applies, dayText, periodBlock, place, roomText,
  sectionName, slotText, teacherIds, teacherText } from '../../shared/model'
import type { Data, Day, Entry, Snapshot, Term } from '../../shared/model'
import { applyMoves, fixed } from '../../shared/solver'
import type { Candidate, SearchResult } from '../../shared/solver'
import type { BatchMode, BatchResult } from '../../shared/batch-schedule'
import { selectRoomIds } from '../../shared/room-choices'
import { validate } from '../../shared/validator'
import type { Issue } from '../../shared/validator'
import { Check as CheckBox, Confirm, Dialog, Empty, Field, Heading, Level, Multi, Pick, Tabs } from '../components'
import { useStore } from '../store'

const viewOptions = ['学年別', '教員別', '教室別', '学科総合']
const dragKey = 'application/x-gakka-placement'
type Edit = { entry: Entry; original?: string }
const status = { impossible: '出講条件または固定済みの配置が矛盾しています', timeout: '3 秒以内に修正案が見つかりませんでした',
  exhausted: '探索範囲内に修正案がありませんでした', ok: '' }
const modes = [
  ['unplaced', '未配置科目を一括自動配置', '未配置のクラスに曜日・時限と教室を割り当てます。'],
  ['rooms', '教室のみ一括自動割当・再配分', '曜日・時限を固定したまま、教室を割り当て直します。'],
  ['rebuild', '時間割をゼロから組み直す（未ロック科目）', '固定していない授業の時間割を組み直します。'],
  ['local', 'エラー・選択科目の局部修復', '選択した科目やエラーを対象に、最大3科目の変更で修正案を探します。'],
] as const
type Mode = typeof modes[number][0]

export function TimetablePage() {
  const { work, term, past, future, busy, undo, redo, commit, run, export: exportBook, notify } = useStore()
  const { data, revision, year } = work!
  const [view, setView] = useState(3)
  const [filter, setFilter] = useState('')
  const [phase, setPhase] = useState(0)
  const [lockConfirm, setLockConfirm] = useState(false)
  const [selection, setSelection] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const [issue, setIssue] = useState('')
  const [result, setResult] = useState<{ revision: number; term: Term; result: SearchResult }>()
  const [batch, setBatch] = useState<{ revision: number; term: Term; result: BatchResult }>()
  const [selectMode, setSelectMode] = useState(false)
  const [mode, setMode] = useState<Mode>('unplaced')
  const [resetRooms, setResetRooms] = useState(false)
  const [confirmRebuild, setConfirmRebuild] = useState(false)
  const [preview, setPreview] = useState<number>()
  const [dragOver, setDragOver] = useState('')
  const activeBatch = batch?.revision === revision && batch.term === term ? batch : undefined
  const batchData = useMemo(() => activeBatch ? {
    ...data, entries: [...data.entries.filter(e => e.term !== term), ...activeBatch.result.entries],
  } : data, [activeBatch, data, term])
  const issues = useMemo(() => validate(batchData, term), [batchData, term])
  const termEntries = data.entries.filter(e => e.term === term)
  const displayedEntries = activeBatch?.result.entries ?? termEntries
  const outstanding = data.sections.filter(s => {
    const c = data.courses.find(c => c.id === s.courseId)
    return c && applies(c, term) && !c.inactive && !s.inactive && !displayedEntries.some(e => e.sectionId === s.id)
  })
  const phases = PHASES.map((name, index) => {
    const entries = displayedEntries.filter(e => data.courses.some(c => c.phase === index + 1 && data.sections.some(s => s.id === e.sectionId && s.courseId === c.id)))
    const missing = outstanding.filter(s => data.courses.some(c => c.id === s.courseId && c.phase === index + 1)).length
    return { name, entries, missing, locked: entries.length > 0 && entries.every(e => e.locked) }
  })
  const roomOptions: [string, string][] = data.rooms.map(r => [r.id, [r.code, r.name].filter(Boolean).join(' ')])
  const teaching = data.periods.filter(p => p.teaching)
  const filterOptions: [string, string][] = view === 0 ? [['', 'すべての学年'], ...[1, 2, 3, 4].map(n => [String(n), n + '年'] as [string, string]), ['common', '共通']] :
    view === 1 ? [['', 'すべての教員'], ...data.teachers.map(t => [t.id, t.name] as [string, string])] :
    [['', 'すべての教室'], ...roomOptions]
  const current = result?.revision === revision && result.term === term ? result.result : undefined
  const primaryError = issues.find(x => x.key === issue) ?? issues.find(x => x.level === 'error' && x.sections.length)
  const candidate = preview === undefined ? undefined : current?.candidates[preview]
  const selectedSection = outstanding.find(s => s.id === selection)
  const selectedForRepair = selectedSection ?? termEntries.find(e => e.sectionId === selection)
  const previewing = !!candidate || !!activeBatch
  const changedEntries = new Set(activeBatch ? activeBatch.result.entries.filter(e => {
    const original = termEntries.find(before => before.id === e.id)
    return !original || original.day !== e.day || original.period !== e.period || original.length !== e.length ||
      original.roomIds.length !== e.roomIds.length || original.roomIds.some(r => !e.roomIds.includes(r))
  }).map(e => e.id) : [])
  const removed = activeBatch ? termEntries.filter(e => !activeBatch.result.entries.some(after => after.id === e.id)).length : 0
  function fitsView(e: Entry) {
    if (!filter || view === 3) return true
    if (view === 1) return teacherIds(data, e.sectionId).includes(filter)
    if (view === 2) return e.roomIds.includes(filter)
    const grade = data.courses.find(c => c.id === data.sections.find(s => s.id === e.sectionId)?.courseId)?.grade
    return String(grade ?? 'common') === filter
  }
  const visual = new Map(displayedEntries.map(e => [e.id, e]))
  candidate?.moves.forEach(m => visual.set(m.after.id, m.after))
  const entries = [...visual.values()].filter(fitsView)
  const isLocked = (e: Entry) => fixed(data, e)
  const slot = (sid: string, day: Day, period: number) => {
    const s = data.sections.find(s => s.id === sid)
    const c = data.courses.find(c => c.id === s?.courseId)
    return place(sid, term, day, period, c?.length ?? 1)
  }
  function add(day: Day, period: number) {
    const sid = selectedSection?.id ?? outstanding[0]?.id
    if (!sid) { notify('未配置の科目を条件・マスタで登録してください。'); return }
    setEdit({ entry: slot(sid, day, period) })
  }
  function drop(event: DragEvent, day: Day, period: number, target?: Entry) {
    event.preventDefault(); event.stopPropagation(); setDragOver('')
    if (busy || previewing) return
    const drag = event.dataTransfer.getData(dragKey)
    const [source, id] = drag.split(':')
    if (source === 'section' && outstanding.some(s => s.id === id)) { setEdit({ entry: slot(id, day, period) }); return }
    const before = termEntries.find(e => e.id === id)
    if (!before || isLocked(before) || target?.id === before.id) return
    if (target && isLocked(target)) { notify('固定中の授業とは入れ替えできません。'); return }
    void commit(d => {
      const entry = d.entries.find(e => e.id === before.id)!
      if (target) {
        const other = d.entries.find(e => e.id === target.id)!
        other.day = before.day; other.period = before.period; other.roomIds = before.roomIds
        entry.roomIds = target.roomIds
      }
      entry.day = day; entry.period = period
    })
  }
  async function search(sectionIds: string[], requested?: Issue) {
    setPreview(undefined); setResult(undefined); setBatch(undefined)
    const found = await run(() => window.api.solve(year.id, term, sectionIds, requested?.key))
    if (found) setResult({ revision, term, result: found })
  }
  async function searchBatch(mode: BatchMode) {
    setPreview(undefined); setResult(undefined); setBatch(undefined)
    const found = await run(() => window.api.schedule(year.id, term, mode, mode === 'unplaced' && resetRooms))
    if (found) { setView(3); setFilter(''); setSelection(''); setIssue(''); setBatch({ revision, term, result: found }) }
  }
  function focusIssue(target: Issue) {
    setIssue(target.key)
    setSelection('')
    if (target.entries.length) document.getElementById('entry-' + target.entries[0])?.scrollIntoView({ block: 'nearest' })
  }
  return <>
    <Heading title="時間割編集" detail={`${TERM_NAMES[term]}の時間割を作成し、配置と担当条件を確認します。`} actions={<>
      <button onClick={() => void undo()} disabled={!past.length || busy} title="元に戻す"><Undo2 size={15} />元に戻す</button>
      <button className="icon" onClick={() => void redo()} disabled={!future.length || busy} aria-label="やり直す"><Redo2 size={16} /></button>
      <button onClick={() => setSnapshotOpen(true)}><Archive size={15} />案を比較</button>
      <button className="primary" disabled={busy || !data.sections.length} onClick={() => setSelectMode(true)}>
        <Sparkles size={16} />自動配置・修復<ChevronDown size={14} /></button>
    </>} />
    <div className="workbench">
      <aside className="work-left">
        <section className="panel compact">
          <div className="panel-head"><div><h2>配置ステップ</h2><p>方針に沿って順番に確認</p></div></div>
          <div className="phases">{phases.map((p, i) => <button className={phase === i + 1 ? 'selected' : ''} key={p.name}
            onClick={() => setPhase(phase === i + 1 ? 0 : i + 1)}>
            <span className={'phase-num' + (p.locked ? ' finished' : '')}>{p.locked ? <Check size={12} /> : i + 1}</span>
            <span>{p.name}</span><ChevronRight className="muted" size={12} /></button>)}</div>
          {phase > 0 && <div className="phase-footer"><span>{phases[phase - 1].entries.length} 件配置・{phases[phase - 1].missing} 件未配置</span>
            <button disabled={busy || previewing || !phases[phase - 1].entries.length} onClick={() => setLockConfirm(true)}>
              {phases[phase - 1].locked ? <UnlockKeyhole size={14} /> : <LockKeyhole size={14} />}
              {phases[phase - 1].locked ? '固定を解除' : 'この段階を固定'}</button></div>}
        </section>
        <section className="panel compact pool">
          <div className="panel-head"><div><h2>未配置コマ</h2><p>選択して時限を指定</p></div><span className="count">{outstanding.length}</span></div>
          <div className="pool-list">{outstanding.filter(s => !phase || data.courses.find(c => c.id === s.courseId)?.phase === phase).map(s =>
            <button key={s.id} className={'pool-item' + (selection === s.id ? ' selected' : '')} disabled={previewing} draggable={!previewing}
              onDragStart={e => { e.dataTransfer.setData(dragKey, 'section:' + s.id); e.dataTransfer.effectAllowed = 'move' }}
              onClick={() => setSelection(selection === s.id ? '' : s.id)}>
              <CalendarPlus size={15} /><span>{sectionName(data, s.id)}<small>{teacherText(data, s.id) || '担当未設定'}</small></span>
            </button>)}
            {outstanding.length === 0 && <p className="muted note">未配置コマはありません。</p>}</div>
        </section>
      </aside>
      <section className="panel calendar-panel">
        <div className="calendar-toolbar"><Tabs labels={viewOptions} value={view} set={i => { setView(i); setFilter('') }} />
          <div className="spacer" />{view !== 3 && <Pick label="時間割の絞り込み" value={filter} set={setFilter} options={filterOptions} />}
        </div>
        {candidate && <div className="preview-bar"><Sparkles size={14} />修正案 {Number(preview) + 1} のプレビュー <button className="ghost" onClick={() => setPreview(undefined)}>終了</button></div>}
        {activeBatch && <div className="preview-bar"><Sparkles size={14} />一括処理のプレビュー <button className="ghost" onClick={() => setBatch(undefined)}>終了</button></div>}
        {data.courses.length === 0 && <div className="empty-strip"><span>科目を追加すると時間割を編集できます。</span>
          <button onClick={() => useStore.setState({ page: 'master', masterTab: 1 })}><Plus size={14} />科目を登録</button>
          <button className="ghost" onClick={() => useStore.setState({ page: 'settings' })}>サンプルで試す</button></div>}
        <div className="table-scroll calendar-scroll">
          <table className="calendar"><thead><tr><th scope="col">時限</th>{DAYS.slice(0, 6).map(day => <th key={day} scope="col">{dayText(day)}曜</th>)}</tr></thead>
            <tbody>{teaching.map(p => <tr key={p.id}><th scope="row">{p.label}<small>{p.start}–{p.end}</small></th>
              {DAYS.slice(0, 6).map(day => {
                const key = day + p.id
                const cell = entries.filter(e => e.day === day && (e.period === p.id || periodBlock(data.periods, e.period, e.length).some(q => q.id === p.id)))
                const addClass = (dragOver === key ? ' drop-target' : '') + (selection ? ' placement' : '')
                return <td key={day} className={addClass} onDragOver={e => { if (e.dataTransfer.types.includes(dragKey)) { e.preventDefault(); setDragOver(key) } }}
                  onDragLeave={e => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragOver('') }}
                  onDrop={e => drop(e, day, p.id)} onDoubleClick={() => { if (!cell.length && !previewing) add(day, p.id) }}>
                  {cell.map(e => {
                    const own = issues.filter(x => x.entries.includes(e.id))
                    const changed = changedEntries.has(e.id) || candidate?.moves.some(m => m.after.id === e.id)
                    const continuation = p.id !== e.period
                    const c = data.courses.find(c => c.id === data.sections.find(s => s.id === e.sectionId)?.courseId)
                    const tone = (Math.max(0, CATEGORIES.indexOf(c?.category ?? '')) + (c?.grade ?? 0)) % 5
                    return <button type="button" id={continuation ? undefined : 'entry-' + e.id} key={e.id}
                      className={`lesson tone-${tone}` + (continuation ? ' continuation' : '') + (changed ? ' changed' : '') +
                        (own.some(i => i.level === 'error') ? ' lesson-error' : '') + (e.sectionId === selection || own.some(i => i.key === issue) ? ' highlighted' : '')}
                      draggable={!isLocked(e) && !previewing} onDoubleClick={event => { event.stopPropagation(); if (!previewing) setEdit({ entry: structuredClone(e), original: e.id }) }}
                      onClick={() => { if (!previewing) { setSelection(selection === e.sectionId ? '' : e.sectionId); setIssue('') } }}
                      onKeyDown={evt => { if (evt.key === 'Enter' && !previewing) { evt.preventDefault(); setEdit({ entry: structuredClone(e), original: e.id }) } }}
                      onDragStart={event => { event.dataTransfer.setData(dragKey, 'entry:' + e.id); event.dataTransfer.effectAllowed = 'move' }}
                      onDrop={event => drop(event, day, e.period, e)} title={`${sectionName(data, e.sectionId)}　${slotText(e)}`}>
                      <strong>{continuation ? '↳ ' : ''}{sectionName(data, e.sectionId)}</strong>
                      {!continuation && <small>{[teacherText(data, e.sectionId), roomText(data, e.roomIds)].filter(Boolean).join(' / ') || '担当・教室未設定'}</small>}
                      <span className="lesson-icons">{isLocked(e) && <LockKeyhole size={11} />}{own[0] && <Level level={own[0].level} />}</span>
                    </button>
                  })}
                  {!cell.length && selectedSection && !previewing && <button className="empty-cell" onClick={() => add(day, p.id)} aria-label={`${dayText(day)}曜 ${p.label}に配置`}><Plus size={16} /></button>}
                </td>
              })}
            </tr>)}</tbody>
          </table>
        </div>
        <footer className="panel-foot calendar-foot"><span>{termEntries.length} コマ配置済み</span><div className="spacer" />
          <button className="ghost" onClick={() => void exportBook({ kind: 'teacher-xlsx' })}><FileSpreadsheet size={15} />教員別 Excel</button>
          <button className="ghost" onClick={() => void exportBook({ kind: 'teacher-pdf' })}><FileText size={15} />教員別 PDF</button></footer>
      </section>
      <aside className="work-right">
        <section className="panel compact">
          <div className="panel-head"><div><h2>配置チェック</h2><p>保存前後の配置を随時確認</p></div><CircleAlert size={17} className="muted" /></div>
          <div className="issue-summary"><span className="badge red">エラー {issues.filter(i => i.level === 'error').length}</span>
            <span className="badge amber">警告 {issues.filter(i => i.level === 'warning').length}</span></div>
          <div className="issue-list">{issues.map(x => <button type="button" key={x.key} className={issue === x.key ? 'selected' : ''}
            onClick={() => focusIssue(x)}><Level level={x.level} /><span>{x.text}</span></button>)}
            {!issues.length && <p className="note muted">エラー・警告はありません。</p>}</div>
        </section>
        {activeBatch && <section className="panel compact repair-list">
          <div className="panel-head"><div><h2>一括処理の結果</h2><p>変更 {changedEntries.size} 件・配置解除 {removed} 件</p></div></div>
          {activeBatch.result.timedOut && <p className="note muted">制限時間までに作成した案を表示しています。</p>}
          {activeBatch.result.failures.length > 0 && <div className="issue-list">{activeBatch.result.failures.map(f =>
            <p key={f.sectionId + f.reason} className="note"><b>{sectionName(data, f.sectionId)}</b><br />{f.reason}</p>)}</div>}
          <div className="panel-foot"><button className="primary" disabled={busy || !changedEntries.size && !removed} onClick={async () => {
            if (await commit(d => { d.entries = [...d.entries.filter(e => e.term !== term), ...activeBatch.result.entries] })) {
              setBatch(undefined); notify('配置案を適用しました。')
            }
          }}><Check size={15} />この案を適用</button></div>
        </section>}
        {current && <section className="panel compact repair-list">
          <div className="panel-head"><div><h2>修正案</h2><p>変更の少ない順</p></div><Sparkles size={16} className="muted" /></div>
          {current.status !== 'ok' && <div className="note"><b>{status[current.status]}</b>{current.reasons.map(r => <p key={r}>{r}</p>)}</div>}
          {current.candidates.map((c, i) => <div className={'candidate' + (preview === i ? ' selected' : '')} key={i}>
            <button className="candidate-button" onClick={() => setPreview(preview === i ? undefined : i)}>
              <b>案 {i + 1}</b><span>変更 {c.moves.length} 件・新規警告 {c.warnings} 件</span></button>
            {preview === i && <><Diff data={data} candidate={c} /><button className="primary apply" disabled={busy} onClick={async () => {
              if (result?.revision !== useStore.getState().work?.revision) return
              if (await commit(d => applyMoves(d, c.moves))) { setResult(undefined); setPreview(undefined); setIssue(''); notify('修正案を適用しました。') }
            }}><Check size={15} />適用</button></>}
          </div>)}
        </section>}
      </aside>
    </div>
    {edit && <PlacementDialog edit={edit} set={setEdit} close={() => setEdit(undefined)} />}
    {selectMode && <Dialog title="自動配置・教室割当モードを選択" close={() => setSelectMode(false)} label="プレビュー実行"
      submit={busy ? undefined : () => {
        setSelectMode(false)
        if (mode === 'rebuild') setConfirmRebuild(true)
        else if (mode === 'local') {
          const sectionId = selectedForRepair && ('sectionId' in selectedForRepair ? selectedForRepair.sectionId : selectedForRepair.id)
          void (sectionId ? search([sectionId]) : search([], primaryError))
        } else void searchBatch(mode)
      }}>
      <div className="mode-options">{modes.map(([value, title, detail]) => <div className={mode === value ? 'selected' : ''} key={value}>
        <label><input type="radio" name="schedule-mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
          <span><strong>{title}</strong><small>{detail}</small></span></label>
        {value === 'unplaced' && mode === 'unplaced' && <CheckBox label="未ロック科目の既存教室割当もリセットして最適化する" value={resetRooms} set={setResetRooms} />}
      </div>)}</div>
    </Dialog>}
    {confirmRebuild && <Confirm title="時間割を組み直す" close={() => setConfirmRebuild(false)}
      message="固定していない授業を未配置に戻した状態から、新しい時間割案を作成します。適用する前にプレビューで確認できます。"
      apply={() => { setConfirmRebuild(false); void searchBatch('rebuild') }} />}
    {snapshotOpen && <SnapshotDialog close={() => setSnapshotOpen(false)} />}
    {lockConfirm && <Confirm title="配置ステップの固定" message="この段階で配置した授業の固定状態をまとめて変更します。"
      close={() => setLockConfirm(false)} apply={async () => {
        const block = phases[phase - 1]
        if (await commit(d => d.entries.filter(e => block.entries.some(x => x.id === e.id)).forEach(e => { e.locked = !block.locked }))) setLockConfirm(false)
      }} />}
  </>
}

function Diff({ data, candidate }: { data: Data; candidate: Candidate }) {
  return <ul className="diff">{candidate.moves.map(m => <li key={m.after.id}><b>{sectionName(data, m.after.sectionId)}</b>
    <del>{m.before ? [slotText(m.before), roomText(data, m.before.roomIds)].filter(Boolean).join(' / ') : '未配置'}</del>
    <ins>{[slotText(m.after), roomText(data, m.after.roomIds)].filter(Boolean).join(' / ')}</ins>
  </li>)}</ul>
}

function PlacementDialog({ edit, set, close }: { edit: Edit; set: (e: Edit) => void; close: () => void }) {
  const { work, commit, notify } = useStore()
  const { data } = work!
  const { entry, original } = edit
  const patch = (v: Partial<Entry>) => set({ ...edit, entry: { ...entry, ...v } })
  const options = data.sections.filter(s => !s.inactive && data.courses.some(c => c.id === s.courseId && !c.inactive && applies(c, entry.term)) &&
    (s.id === entry.sectionId || !data.entries.some(e => e.term === entry.term && e.sectionId === s.id && e.id !== original)))
  const preview = { ...data, entries: [...data.entries.filter(e => e.id !== entry.id), entry] }
  const warnings = validate(preview, entry.term).filter(i => i.entries.includes(entry.id))
  return <Dialog title={original ? '授業の配置を編集' : '授業を配置'} close={close} large submit={async () => {
    if (!entry.sectionId) return
    if (await commit(d => { d.entries = [...d.entries.filter(e => e.id !== entry.id), entry] })) { notify('配置を保存しました。'); close() }
  }} secondary={original && <button type="button" className="danger" onClick={async () => {
    if (await commit(d => { d.entries = d.entries.filter(e => e.id !== original) })) close()
  }}>未配置に戻す</button>}>
    <div className="form-grid"><Field label="科目・クラス" wide><Pick options={options.map(s => [s.id, sectionName(data, s.id)])} value={entry.sectionId}
      set={sectionId => patch({ sectionId, length: data.courses.find(c => c.id === data.sections.find(s => s.id === sectionId)?.courseId)?.length ?? 1 })} /></Field>
      <Field label="曜日"><Pick options={DAYS.slice(0, 6).map(d => [d, dayText(d) + '曜'])} value={entry.day} set={day => patch({ day: day as Day })} /></Field>
      <Field label="開始時限"><Pick options={data.periods.filter(x => x.teaching).map(p => [String(p.id), p.label])} value={String(entry.period)} set={p => patch({ period: Number(p) })} /></Field>
      <div className="field wide"><span>教室</span><div className="inline-wrap">
        <button type="button" disabled={!entry.roomIds.length || fixed(data, entry)} onClick={() => patch({ roomIds: [] })}>教室を解除</button>
        <button type="button" disabled={fixed(data, entry)} onClick={() => {
          const roomIds = selectRoomIds(data, entry)
          if (roomIds) patch({ roomIds })
          else notify('この曜日・時限に必要な数の空き教室がありません。')
        }}><Sparkles size={15} />この科目の教室を自動選択</button>
      </div><Multi options={data.rooms.map(r => [r.id, r.code + ' ' + r.name])} value={entry.roomIds} set={roomIds => patch({ roomIds })} /></div>
      <CheckBox label="配置を固定する" value={entry.locked} set={locked => patch({ locked })} />
    </div>
    {!!warnings.length && <div className="dialog-checks">{warnings.map(w => <p key={w.key}><Level level={w.level} />{w.text}</p>)}</div>}
  </Dialog>
}

function SnapshotDialog({ close }: { close: () => void }) {
  const { work, run, commit, notify } = useStore()
  const [list, setList] = useState<Snapshot[]>([])
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<{ snapshot: Snapshot; data: Data }>()
  const [restore, setRestore] = useState(false)
  const { data, year } = work!
  useEffect(() => {
    let active = true
    void window.api.snapshots(year.id).then(value => { if (active) setList(value) })
      .catch(() => { if (active) notify('保存した案を読み込めませんでした。') })
    return () => { active = false }
  }, [year.id, notify])
  const differences = chosen ? [...new Set([...data.entries, ...chosen.data.entries].map(e => e.id))].flatMap(id => {
    const current = data.entries.find(e => e.id === id)
    const older = chosen.data.entries.find(e => e.id === id)
    return JSON.stringify(current) !== JSON.stringify(older) ? [{ current, older, id }] : []
  }) : []
  if (restore && chosen) return <Confirm title="保存した案に戻す" message={`「${chosen.snapshot.name}」の保存時点に戻します。元に戻す操作で直前の状態に戻れます。`}
    close={() => setRestore(false)} apply={async () => {
      if (await commit(d => Object.assign(d, chosen.data))) { notify('保存した案に戻しました。'); close() }
    }} />
  return <Dialog title="時間割案の保存と比較" close={close} large submit={async () => {
    if (!name.trim()) return
    const updated = await run(() => window.api.snapshot(year.id, name))
    if (updated) { setList(updated); setName(''); notify('現在の案を保存しました。') }
  }} label="現在の案を保存" secondary={chosen && <button type="button" onClick={() => setRestore(true)}>この案に戻す</button>}>
    <Field label="新しいスナップショット名"><input value={name} onChange={e => setName(e.target.value)} placeholder="例：教員確認前の案" /></Field>
    <div className="snapshot-list">{list.map(snapshot => <button key={snapshot.id} type="button" className={chosen?.snapshot.id === snapshot.id ? 'selected' : ''}
      onClick={async () => { const result = await run(() => window.api.snapshotData(year.id, snapshot.id)); if (result) setChosen({ snapshot, data: result }) }}>
      <Archive size={15} />{snapshot.name}<span className="muted">{new Date(snapshot.created).toLocaleString('ja-JP')}</span></button>)}</div>
    {chosen && <><h3>保存した案 → 現在の配置（{differences.length} 件）</h3>
      {!differences.length && <Empty>時間割の差分はありません。</Empty>}
      <ul className="diff">{differences.map(({ current, older, id }) => <li key={id}>
        <b>{current ? sectionName(data, current.sectionId) : sectionName(chosen.data, older!.sectionId)}</b>
        <del>{older ? [TERM_NAMES[older.term], slotText(older), roomText(chosen.data, older.roomIds)].join(' / ') : '未配置'}</del>
        <ins>{current ? [TERM_NAMES[current.term], slotText(current), roomText(data, current.roomIds)].join(' / ') : '未配置'}</ins>
      </li>)}</ul></>}
  </Dialog>
}
