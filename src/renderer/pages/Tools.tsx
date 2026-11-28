import { useState } from 'react'
import { Archive, BookOpen, ChevronRight, DatabaseBackup, Download, FileSpreadsheet, FolderOpen, GraduationCap, HardDriveUpload, Plus, Save, Trash2, Upload } from 'lucide-react'
import { TERMS, TERM_NAMES, applies, canDeleteYear, minutes } from '../../shared/model'
import type { Period } from '../../shared/model'
import type { ImportPreview, Template } from '../../shared/io-types'
import { validate } from '../../shared/validator'
import { Confirm, Dialog, Field, Heading, Pick } from '../components'
import { useStore } from '../store'

export function AnnualPage() {
  const { work, busy, export: exportBook } = useStore()
  const { data, year } = work!
  const issues = validate(data)
  const sheets = ['前期_総合時間割', '後期_総合時間割', '年間_科目・教員・教室一覧', '教員別_年間担当コマ集計']
  return <>
    <Heading title="年間大学提出出力" detail={`${year.label}の前期・後期を 1 つの Excel ファイルに出力します。`} actions={
      <button className="primary" disabled={busy} onClick={() => void exportBook({ kind: 'annual' })}><FileSpreadsheet size={16} />年間時間割を出力</button>} />
    <div className="split-layout">
      <section className="panel padded"><div className="section-title"><span className="module-icon green"><FileSpreadsheet size={24} /></span>
        <div><h2>大学提出用 Excel</h2><p>4 シート・.xlsx</p></div></div>
        <ol className="plain-list">{sheets.map((s, i) => <li key={s}><span className="phase-num">{i + 1}</span>{s}</li>)}</ol>
      </section>
      <section className="panel padded"><div className="section-title"><div><h2>出力する年度の配置状況</h2><p>{year.label}</p></div></div>
        <div className="metric-row">{TERMS.map(term => {
          const placed = data.entries.filter(e => e.term === term).length
          const all = data.sections.filter(s => !s.inactive && data.courses.some(c => c.id === s.courseId && !c.inactive && applies(c, term))).length
          return <div key={term}><span>{TERM_NAMES[term]}</span><b>{placed} / {all}</b><small>配置済みのクラス</small></div>
        })}</div>
        <div className="inline-wrap"><span className="badge red">エラー {issues.filter(i => i.level === 'error').length}</span>
          <span className="badge amber">警告 {issues.filter(i => i.level === 'warning').length}</span></div>
        <p className="muted">未配置の科目も一覧に記載されます。</p>
      </section>
    </div>
  </>
}

const kinds: [Template, string][] = [
  ['teachers', '教員テンプレート'], ['courses', '科目テンプレート'], ['students', '学生テンプレート'],
]
export function TransferPage() {
  const { work, run, accept, open, notify, export: exportBook, busy } = useStore()
  const { year, revision, data } = work!
  const [kind, setKind] = useState<Template>('teachers')
  const [preview, setPreview] = useState<ImportPreview>()
  const [group, setGroup] = useState('')
  return <>
    <Heading title="読込・バックアップ" detail="標準 Excel テンプレートの取り込みと、ローカルデータのバックアップ・復元を行います。" />
    <div className="split-layout">
      <section className="panel padded"><div className="section-title"><span className="module-icon"><Upload size={22} /></span><div><h2>Excel ファイルを取り込む</h2>
        <p>取込先　{year.label}</p></div></div>
        <div className="stack"><Field label="ファイルの種類"><Pick options={kinds} value={kind} set={k => setKind(k as Template)} /></Field>
          <button className="primary" disabled={busy} onClick={async () => { const result = await run(() => window.api.importBook(kind)); if (result) setPreview(result) }}>
            <FolderOpen size={16} />ファイルを選択して確認</button></div>
        <div className="section-title divider"><div><h3>標準テンプレートを保存</h3></div></div>
        <div className="inline-wrap">{kinds.map(([template]) =>
          <button key={template} onClick={() => void exportBook({ kind: 'template', template })}><Download size={14} />{template}.xlsx</button>)}</div>
      </section>
      <section className="panel padded"><div className="section-title"><span className="module-icon"><Archive size={22} /></span><div><h2>データベース</h2>
        <p>全年度・スナップショットを単一ファイルに保存</p></div></div>
        <div className="stack"><button disabled={busy} onClick={async () => {
          const path = await run(() => window.api.backup()); if (path) notify('バックアップを保存しました　' + path)
        }}><DatabaseBackup size={16} />バックアップを保存</button>
          <button disabled={busy} onClick={async () => {
            const years = await run(() => window.api.restore())
            if (years?.length) { await open(years.some(y => y.id === year.id) ? year.id : years[0].id); notify('バックアップを復元しました。') }
          }}><HardDriveUpload size={16} />バックアップから復元</button></div>
        <p className="muted">写真と研究ファイルは元のフォルダに保存されます。端末を移行した場合はフォルダとファイルを再指定してください。</p>
      </section>
    </div>
    {preview && <Dialog title="取込内容を確認" close={() => setPreview(undefined)} large label="この年度に取り込む" submit={async () => {
      const result = await run(() => window.api.applyImport(year.id, revision, preview.kind === 'students' ? group : ''))
      if (result) { accept(result, true); setPreview(undefined); notify('取込が完了しました。') }
    }}>
      <p><b>{preview.name}</b>　<ChevronRight size={13} className="inline-icon" />　{year.label}</p>
      <div className="inline-wrap">{([
        ['教員', preview.data.teachers.length], ['科目', preview.data.courses.length], ['クラス', preview.data.sections.length],
        ['担当', preview.data.assignments.length], ['教室', preview.data.rooms.length], ['学生', preview.data.students.length],
      ] as const).filter(([, count]) => count).map(([name, count]) => <span key={name} className="badge blue">{name} {count} 件</span>)}</div>
      {preview.kind === 'students' && <Field label="学生の所属研究室"><Pick options={[[ '', '未所属'], ...data.groups.map(g => [g.id, g.name] as [string, string])]} value={group} set={setGroup} /></Field>}
      <p className="muted">同一と判定できる登録は既存の設定を使用します。</p>
      <div className="table-scroll import-preview"><table className="data-table"><thead><tr><th>種別</th><th>名称</th><th>情報</th></tr></thead><tbody>
        {[...preview.data.teachers.map(t => ['教員', t.name, t.role]), ...preview.data.courses.map(c => ['科目', c.name, TERM_NAMES[c.term] + ' / ' + c.category]),
          ...preview.data.rooms.map(r => ['教室', r.code, r.name]), ...preview.data.students.map(s => ['学生', s.name, s.number])].map(([type, name, info], i) =>
          <tr key={i}><td>{type}</td><td>{name}</td><td>{info}</td></tr>)}</tbody></table></div>
      {!!preview.notes.length && <ul className="simple-notes">{preview.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
    </Dialog>}
  </>
}

export const CREATE_FORMAL_YEAR = '空白の正式年度を新規作成'

export function CreateFormalYearDialog({ close }: { close: () => void }) {
  const { run, open, notify, busy } = useStore()
  const [value, setValue] = useState('')
  return <Dialog title={CREATE_FORMAL_YEAR} close={close} label="作成する" submit={busy ? undefined : async () => {
    const result = await run(() => window.api.createFormalYear(value))
    if (!result) return
    await open(result.year.id)
    useStore.setState({ page: 'timetable', term: 'spring' })
    notify(`${result.year.label}を作成しました。`)
    close()
  }}>
    <p>標準の時限設定で空白の年度を作成します。現在の年度の時間割や名簿は引き継ぎません。</p>
    <Field label="学年度（西暦 4 桁）"><input required autoFocus inputMode="numeric" maxLength={4} placeholder="例：2027"
      value={value} onChange={event => setValue(event.target.value)} /></Field>
  </Dialog>
}

export function SettingsPage() {
  const { work, years, open, run, commit, notify, busy, deleteYear } = useStore()
  const { year, data } = work!
  const [periods, setPeriods] = useState<Period[]>()
  const [span, setSpan] = useState<number>()
  const [action, setAction] = useState<'formal' | 'sandbox' | 'demo' | 'inherit' | 'delete'>()
  const [label, setLabel] = useState('')
  const timing = periods ?? data.periods
  const max = span ?? data.spanMinutes
  const deletable = canDeleteYear(year, years)
  const deleteLabel = year.sandbox ? 'このテスト用ワークスペースを削除' : 'この年度を削除'
  function patch(pid: number, v: Partial<Period>) { setPeriods(timing.map(p => p.id === pid ? { ...p, ...v } : p)) }
  async function save() {
    if (timing.some((p, i) => !p.label.trim() || !/^\d\d:\d\d$/.test(p.start) || !/^\d\d:\d\d$/.test(p.end) ||
      minutes(p.start) >= minutes(p.end) || i > 0 && minutes(timing[i - 1].end) > minutes(p.start)) || max < 60 || max > 1440) {
      notify('時限の開始・終了、前後の間隔、拘束時間上限を確認してください。'); return
    }
    if (await commit(d => { d.periods = timing; d.spanMinutes = max })) { setPeriods(undefined); setSpan(undefined); notify('時限設定を保存しました。') }
  }
  return <>
    <Heading title="年度引き継ぎ・設定" detail={year.label} actions={
      <button onClick={() => void run(() => window.api.openManual())}><BookOpen size={16} />操作マニュアル（PDF）</button>} />
    <div className="split-layout">
      <section className="panel padded"><div className="section-title"><span className="module-icon"><GraduationCap size={22} /></span><div><h2>学年度・ワークスペース</h2></div></div>
        <Field label="表示する年度"><Pick options={years.map(y => [y.id, y.label + (y.sandbox ? '（テスト）' : '')])} value={year.id} set={v => void open(v)} /></Field>
        <div className="stack divider"><button disabled={year.sandbox || busy} onClick={() => setAction('inherit')}>次年度へ引き継ぐ</button>
          <button disabled={busy} onClick={() => setAction('formal')}><Plus size={15} />{CREATE_FORMAL_YEAR}</button>
          <button disabled={busy} onClick={() => { setLabel(''); setAction('sandbox') }}><Plus size={15} />空白の新規ワークスペースを作成（テスト用）</button>
          <button disabled={busy} onClick={() => { setLabel('サンプル'); setAction('demo') }}><Plus size={15} />架空データ入りのサンプルを作成</button>
          <button className="danger" disabled={busy || !deletable} onClick={() => setAction('delete')}><Trash2 size={15} />{deleteLabel}</button>
          {!deletable && <p className="muted">最後の正式年度は削除できません。</p>}
        </div>
        <p className="muted">引き継ぎでは研究室所属の学生を進級し、4年・M2 を卒業・修了として記録します。独立名簿は設定のみ引き継ぎます。</p>
      </section>
      <section className="panel padded"><div className="section-title"><div><h2>時限と拘束時間</h2><p>年度ごとに設定</p></div>
        <button className="primary" disabled={busy || !periods && span === undefined} onClick={() => void save()}><Save size={15} />設定を保存</button></div>
        <Field label="教員の 1 日拘束時間上限（分）"><input type="number" min={60} max={1440} value={max} onChange={e => setSpan(Number(e.target.value))} /></Field>
        <div className="table-scroll below"><table className="data-table"><thead><tr><th>表示名</th><th>開始</th><th>終了</th></tr></thead><tbody>{timing.map(p => <tr key={p.id}>
          <td><input aria-label={p.label + ' 表示名'} value={p.label} onChange={e => patch(p.id, { label: e.target.value })} /></td>
          <td><input type="time" aria-label={p.label + ' 開始'} value={p.start} onChange={e => patch(p.id, { start: e.target.value })} /></td>
          <td><input type="time" aria-label={p.label + ' 終了'} value={p.end} onChange={e => patch(p.id, { end: e.target.value })} /></td>
        </tr>)}</tbody></table></div>
      </section>
    </div>
    {action === 'formal' && <CreateFormalYearDialog close={() => setAction(undefined)} />}
    {(action === 'sandbox' || action === 'demo') && <Dialog title={action === 'demo' ? '架空データ入りのサンプル' : 'テスト用ワークスペースを作成'}
      close={() => setAction(undefined)} label="作成する" submit={async () => {
        if (!label.trim()) { notify('ワークスペース名を入力してください。'); return }
        const result = await run(() => window.api.create(label, action === 'demo'))
        if (result) { await open(result.year.id); useStore.setState({ page: 'timetable' }) }
      }}><Field label="名前"><input required autoFocus placeholder="例：運用テスト" value={label} onChange={e => setLabel(e.target.value)} /></Field></Dialog>}
    {action === 'inherit' && <Confirm title="次年度へ引き継ぐ"
      message="基礎資料、教員条件、時間割の下書きを次年度に複製します。"
      close={() => setAction(undefined)} apply={async () => {
        const result = await run(() => window.api.inherit(year.id))
        if (result) await open(result.year.id)
        setAction(undefined)
      }} />}
    {action === 'delete' && <Confirm title={deleteLabel} close={() => setAction(undefined)}
      message={`「${year.label}」の年度データとスナップショットを完全に削除します。この操作は元に戻せません。`}
      apply={() => { void deleteYear(year) }} />}
  </>
}
