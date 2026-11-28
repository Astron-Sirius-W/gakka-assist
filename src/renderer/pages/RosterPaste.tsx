import { useMemo, useState } from 'react'
import { gradeLabel, gradeOptions, rosterDetails } from '../../shared/model'
import type { Grade, RosterTarget } from '../../shared/model'
import type { RosterBookPreview } from '../../shared/io-types'
import { existingRosterStudents, previewRosterPaste, previewRosterRows, STUDENT_HEADERS } from '../../shared/roster-paste'
import { Dialog, Field, Pick } from '../components'
import { useStore } from '../store'

const labels = { new: '取り込み対象', registered: '登録済み', duplicate: '入力内で重複', invalid: '入力を確認', 'invalid-grade': '学年を確認' }
const example = STUDENT_HEADERS.join('\t') + '\n0001\t架空 太郎\tカクウ タロウ\t3\t映像,制作\t0001.jpg\t2'

export function RosterPaste({ target, file, close, imported }: {
  target: RosterTarget; file?: RosterBookPreview; close: () => void; imported?: () => void
}) {
  const { work, run, accept, notify, busy } = useStore()
  const [source, setSource] = useState('')
  const [defaultGrade, setDefaultGrade] = useState<Grade>('')
  const { data, year, revision } = work!
  const { name } = rosterDetails(data, target)
  const { rows, error } = useMemo(() => {
    try {
      const existing = existingRosterStudents(data, target)
      return { rows: file ? previewRosterRows(file.rows, existing) : previewRosterPaste(source, existing, defaultGrade), error: '' }
    }
    catch (e) { return { rows: [], error: e instanceof Error ? e.message : String(e) } }
  }, [source, file, data, target.kind, target.id, defaultGrade])
  const ready = rows.filter(row => row.status === 'new')
  const displayHeaders = STUDENT_HEADERS.slice(0, target.kind === 'zemi' ? 7 : 6)
  return <Dialog title={file ? 'Excel ファイルから読込（students.xlsx）' : 'Excel から貼り付け（students.xlsx）'} close={close} large
    submit={ready.length && !busy ? async () => {
      const result = await run(() => window.api.importRoster(year.id, revision, target, ready))
      if (result) {
        if (result.count) accept(result.work, true)
        notify(`${name}に ${result.count} 名を追加しました。`); imported?.(); close()
      }
    } : undefined} label={`${ready.length} 名を取り込む`}>
    <p>取り込み先　<b>{name}</b> <span className="badge blue">{target.kind === 'zemi' ? '研究室連携（自動同期）' : '授業・行事用（独立名簿）'}</span></p>
    {file ? <><p>ファイル　<b>{file.name}</b></p>
      <p className="muted">最初のシートを読み込みました。学籍番号ごとの取り込み結果を確認してください。</p></> : <>
      <p>students.xlsx と同じ順序で、学籍番号・氏名から始まる 2〜7 列を貼り付けられます。見出し付きの場合は列順を問いません。</p>
      <p className="muted">{STUDENT_HEADERS.join(' ／ ')}。見出しがない 3 列は、3 列目が学年として認識できれば学年、それ以外はフリガナです。</p>
      <Field label="Excel のセルを貼り付け（TSV / CSV）" wide><textarea autoFocus rows={5} value={source}
        onChange={e => setSource(e.target.value)} placeholder={example} /></Field>
      <Field label="学年が空欄のときの既定値"><Pick value={defaultGrade} options={[[ '', '指定なし'], ...gradeOptions.slice(1)]}
        set={value => setDefaultGrade(value as Grade)} /></Field>
    </>}
    {target.kind === 'roster' && <p className="muted">独立名簿では面談コマを使用しません。</p>}
    {error && <p className="dialog-checks error-text" role="alert">{error}</p>}
    {file && !rows.length && <p className="muted">取り込み対象の行がありません。</p>}
    {!!rows.length && <>
      <div className="inline-wrap"><span className="badge green">{ready.length} 名を追加</span>
        <span className={'badge ' + (rows.length > ready.length ? 'amber' : 'gray')}>{rows.length - ready.length} 行を除外</span></div>
      <div className="table-scroll import-preview"><table className="data-table"><thead><tr><th>行</th>
        {displayHeaders.map(heading => <th key={heading}>{heading}</th>)}<th>取り込み結果</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.line}><td>{row.line}</td><td>{row.number || '—'}</td><td>{row.name || '—'}</td>
          <td>{row.furigana || '—'}</td><td>{row.status === 'invalid-grade' ? row.rawGrade : gradeLabel(row.grade)}</td>
          <td>{row.tags.join('、') || '—'}</td><td>{row.photoFilename || '—'}</td>{target.kind === 'zemi' && <td>{row.length}</td>}
          <td><span className={'badge ' + (row.status === 'new' ? 'green' : row.status.startsWith('invalid') ? 'red' : 'amber')}>{labels[row.status]}</span></td></tr>)}</tbody>
      </table></div>
    </>}
  </Dialog>
}
