import { useState } from 'react'
import { FileSpreadsheet, Plus, Upload } from 'lucide-react'
import { CATEGORIES, TERM_NAMES, applies, id, sectionName } from '../../shared/model'
import type { Role } from '../../shared/model'
import { loads } from '../../shared/validator'
import { Empty, Heading, Tabs } from '../components'
import { useStore } from '../store'

const roles: (Role | '')[] = ['', '●', '◎', '○']
export function MatrixPage() {
  const { work, term, commit, busy, export: exportBook } = useStore()
  const { data } = work!
  const [category, setCategory] = useState(0)
  const categories = [...new Set([...CATEGORIES, ...data.courses.map(c => c.category)])]
  const courses = data.courses.filter(c => applies(c, term) && c.category === categories[category])
  const sections = data.sections.filter(s => courses.some(c => c.id === s.courseId))
  const applicable = data.sections.filter(s => !s.inactive && data.courses.some(c => applies(c, term) && !c.inactive && c.id === s.courseId))
  const assigned = (id: string) => data.assignments.filter(a => a.sectionId === id).length
  const quota = (s: typeof sections[number]) => s.teacherCount ?? data.courses.find(c => c.id === s.courseId)?.teacherCount ?? 0
  const deficits = applicable.filter(s => assigned(s.id) !== quota(s)).length
  return <>
    <Heading title="コマ配分表" detail={`${TERM_NAMES[term]}のカテゴリ別担当マトリクス`} actions={<>
      <button onClick={() => useStore.setState({ page: 'transfer' })}><Upload size={15} />旧表を取り込む</button>
      <button onClick={() => useStore.setState({ page: 'master', masterTab: 1 })}><Plus size={15} />科目・クラス</button>
      <button className="primary" onClick={() => void exportBook({ kind: 'matrix', term })}><FileSpreadsheet size={15} />Excel 出力</button>
    </>} />
    <section className="panel matrix-panel">
      <div className="section-title panel-pad"><div><h2>担当と定数</h2><p>表のセルをクリックすると担当記号が切り替わります。</p></div>
        <span className={'badge ' + (deficits ? 'amber' : 'green')}>定数の差異 {deficits} 件</span></div>
      <Tabs labels={categories} value={category} set={setCategory} />
      <div className="legend panel-pad inline-wrap"><span className="badge blue">● シラバス執筆</span><span className="badge green">◎ 主任</span><span className="badge gray">○ 担当</span></div>
      {!sections.length && <Empty>この区分に科目はありません。</Empty>}
      {!!sections.length && <div className="table-scroll matrix-scroll wide-scroll" tabIndex={0} aria-label="コマ配分表をスクロール"><table className="matrix">
        <thead><tr><th className="sticky first">教員名・職名</th><th className="sticky second">規定コマ（前・後・計）</th>
          {sections.map(s => { const c = courses.find(c => c.id === s.courseId)!; return <th key={s.id}>
            <strong>{sectionName(data, s.id)}</strong><small>{c.grade ? c.grade + '年' : '共通'}{c.required ? '・必修' : ''}</small>
            <span className={'badge ' + (s.inactive || c.inactive ? 'gray' : assigned(s.id) === quota(s) ? 'green' : 'amber')}>
              {s.inactive || c.inactive ? '非開講' : `定数 ${assigned(s.id)}/${quota(s)}`}</span></th> })}</tr></thead>
        <tbody>{data.teachers.map(t => {
          const load = loads(data, t.id)
          const total = load.spring + load.fall
          return <tr key={t.id}><th className="sticky first"><b>{t.name}</b><small>{t.role}</small></th>
            <td className="sticky second"><div className="koma"><b>{load.spring} / {load.fall} / {total}</b><span>規定 {t.quota}</span></div>
              <progress aria-label={t.name + 'の年間担当コマ'} max={Math.max(1, t.quota)} value={Math.min(total, t.quota)} /></td>
            {sections.map(s => {
              const a = data.assignments.find(a => a.sectionId === s.id && a.teacherId === t.id)
              const next = roles[(roles.indexOf(a?.role ?? '') + 1) % roles.length]
              return <td key={s.id}><button className={'role-mark mark-' + roles.indexOf(a?.role ?? '')}
                aria-label={`${t.name} ${sectionName(data, s.id)} の担当 ${a?.role ?? '未設定'}`} disabled={busy} onClick={() => void commit(d => {
                  d.assignments = d.assignments.filter(x => x.sectionId !== s.id || x.teacherId !== t.id)
                  if (next) d.assignments.push({ id: a?.id ?? id(), sectionId: s.id, teacherId: t.id, role: next })
                })}>{a?.role ?? '·'}</button></td>
            })}</tr>
        })}</tbody>
      </table></div>}
      {sections.length > 0 && !data.teachers.length && <Empty>担当を設定するには教員を登録してください。</Empty>}
    </section>
  </>
}
