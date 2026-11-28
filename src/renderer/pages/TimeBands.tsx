import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { CATEGORIES, id } from '../../shared/model'
import type { TimeBand, TimeBandRule } from '../../shared/model'
import { BAND_NAMES, BAND_TERMS, bandTitle } from '../../shared/time-bands'
import { Check, Confirm, Dialog, Empty, Field, Multi, Pick } from '../components'
import { useStore } from '../store'

const gradeOptions: [string, string][] = [['', '全学年'], ...[1, 2, 3, 4].map(n => [String(n), `${n}年次`] as [string, string])]
const lengthOptions: [string, string][] = [['', 'すべて'], ['1', '1コマ'], ['2', '2コマ連続']]
const severityLabels = { warning: '希望', error: '必須' }

export function TimeBands() {
  const { work, commit, busy, notify } = useStore()
  const data = work!.data
  const [edit, setEdit] = useState<TimeBandRule>()
  const [remove, setRemove] = useState(false)
  const periods = data.periods.filter(p => p.teaching)
  const categories: [string, string][] = [['', '全科目'], ...[...new Set([...CATEGORIES, ...data.courses.map(c => c.category), edit?.category ?? ''])]
    .filter(Boolean).map(c => [c, c] as [string, string])]
  const add = () => setEdit({ id: id(), term: 'both', grade: null, length: null, category: '',
    band: 'morning', periods: [], severity: 'warning', enabled: true })
  const patch = (values: Partial<TimeBandRule>) => { if (edit) setEdit({ ...edit, ...values }) }
  return <section className="panel padded">
    <div className="section-title"><div><h2>学年・授業タイプ別 時間帯集中ルール</h2>
      <p>「希望」は警告と配置候補の優先度に反映され、「必須」は自動配置の対象時限を制限します。</p></div>
      <button className="primary" onClick={add}><Plus size={16} />ルールを追加</button></div>
    {data.timeBandRules.length === 0 ? <Empty>時間帯集中ルールは登録されていません。</Empty> :
      <div className="table-scroll"><table className="data-table band-rules"><thead><tr><th>対象・時間帯</th><th>学期</th><th>条件</th><th>状態</th><th /></tr></thead>
        <tbody>{data.timeBandRules.map(r => <tr key={r.id}><td><b>{bandTitle(r, periods)}</b></td><td>{BAND_TERMS[r.term]}</td>
          <td><span className={'badge ' + (r.severity === 'error' ? 'red' : 'amber')}>{severityLabels[r.severity]}</span></td>
          <td><button aria-pressed={r.enabled} disabled={busy} onClick={() => void commit(d => {
            const rule = d.timeBandRules.find(x => x.id === r.id)
            if (rule) rule.enabled = !rule.enabled
          })}>{r.enabled ? '有効' : '無効'}</button></td>
          <td><button onClick={() => setEdit(structuredClone(r))}>編集</button></td></tr>)}</tbody>
      </table></div>}
    {edit && !remove && <Dialog title="時間帯集中ルールを編集" close={() => setEdit(undefined)} submit={async () => {
      if (edit.band === 'custom' && !edit.periods.length) { notify('対象の時限を選択してください。'); return }
      if (await commit(d => {
        const index = d.timeBandRules.findIndex(r => r.id === edit.id)
        if (index < 0) d.timeBandRules.push(edit); else d.timeBandRules[index] = edit
      })) setEdit(undefined)
    }} secondary={data.timeBandRules.some(r => r.id === edit.id) &&
      <button className="danger" type="button" onClick={() => setRemove(true)}><Trash2 size={15} />ルールを削除</button>}>
      <div className="form-grid">
        <Field label="対象学期"><Pick value={edit.term} options={Object.entries(BAND_TERMS)} set={v => patch({ term: v as TimeBandRule['term'] })} /></Field>
        <Field label="対象学年"><Pick value={String(edit.grade ?? '')} options={gradeOptions} set={v => patch({ grade: v ? Number(v) : null })} /></Field>
        <Field label="授業タイプ"><Pick value={String(edit.length ?? '')} options={lengthOptions} set={v => patch({ length: v ? Number(v) : null })} /></Field>
        <Field label="科目区分"><Pick value={edit.category} options={categories} set={category => patch({ category })} /></Field>
        <Field label="時間帯"><Pick value={edit.band} options={Object.entries(BAND_NAMES)} set={v => patch({ band: v as TimeBand })} /></Field>
        <Field label="条件の強さ"><Pick value={edit.severity} options={Object.entries(severityLabels)}
          set={v => patch({ severity: v as TimeBandRule['severity'] })} /></Field>
        {edit.band === 'custom' && <Field label="許可する時限" wide><Multi options={periods.map(p => [String(p.id), p.label])}
          value={edit.periods.map(String)} set={values => patch({ periods: values.map(Number) })} /></Field>}
        <Check label="ルールを有効にする" value={edit.enabled} set={enabled => patch({ enabled })} />
      </div>
    </Dialog>}
    {edit && remove && <Confirm title="時間帯集中ルールを削除" message={bandTitle(edit, periods)} close={() => setRemove(false)} apply={async () => {
      if (await commit(d => { d.timeBandRules = d.timeBandRules.filter(r => r.id !== edit.id) })) { setRemove(false); setEdit(undefined) }
    }} />}
  </section>
}
