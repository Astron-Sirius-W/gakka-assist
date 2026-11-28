import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Archive, ArrowRightLeft, CalendarDays, CalendarRange, ChevronDown, ClipboardCheck, Download, GraduationCap,
  HardDrive, LoaderCircle, Settings2, ShieldCheck, Table2, X } from 'lucide-react'
import brandIcon from '../../build/icon.svg'
import { APP_NAME } from '../shared/branding'
import { useStore } from './store'
import type { Page } from './store'
import { TimetablePage } from './pages/Timetable'
import { MatrixPage } from './pages/Matrix'
import { MasterPage } from './pages/Master'
import { ZemiPage } from './pages/Zemi'
import { MeetingPage } from './pages/Meeting'
import { RosterPage } from './pages/Roster'
import { AnnualPage, CREATE_FORMAL_YEAR, CreateFormalYearDialog, TransferPage, SettingsPage } from './pages/Tools'
import './style.css'

const nav = [
  ['timetable', '時間割編集', CalendarDays], ['matrix', 'コマ配分表', Table2], ['master', '条件・マスタ', Settings2],
  ['zemi', '研究室管理', GraduationCap], ['meeting', '会議・空き時間', CalendarRange], ['roster', '名簿・出欠表', ClipboardCheck],
  ['annual', '年間大学提出出力', Download], ['transfer', '読込・バックアップ', HardDrive], ['settings', '年度引き継ぎ・設定', ArrowRightLeft],
] as const
const views = { timetable: TimetablePage, matrix: MatrixPage, master: MasterPage, zemi: ZemiPage,
  meeting: MeetingPage, roster: RosterPage, annual: AnnualPage, transfer: TransferPage, settings: SettingsPage }

function App() {
  const { work, years, page, term, busy, message, error, open } = useStore()
  const [createFormal, setCreateFormal] = useState(false)
  useEffect(() => { void open() }, [open])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => useStore.setState({ message: '' }), 7000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' ||
        (e.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName))) return
      e.preventDefault()
      void (e.shiftKey ? useStore.getState().redo() : useStore.getState().undo())
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  const switchPage = (p: Page) => useStore.setState({ page: p })
  const View = views[page]
  function renderNav([key, name, Icon]: typeof nav[number]) {
    return <button key={key} data-page={key} className={'nav-btn' + (page === key ? ' current' : '')} onClick={() => switchPage(key)}
      aria-current={page === key ? 'page' : undefined}><Icon size={17} /><span>{name}</span></button>
  }
  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => switchPage('timetable')}><img className="brand-icon" src={brandIcon} alt="" /><span>{APP_NAME}</span></button>
      <div className="top-context">
        <div className="top-select"><select aria-label="学年度" value={work?.year.id ?? ''} disabled={busy || !work}
          onChange={e => {
            const value = e.target.value
            if (value === 'new-formal') setCreateFormal(true)
            else if (value === 'new' || value === 'manage') switchPage('settings')
            else void open(value)
          }}>
          {years.map(y => <option value={y.id} key={y.id}>{y.label}{y.sandbox ? '（テスト）' : ''}</option>)}
          <option value="new-formal">＋ {CREATE_FORMAL_YEAR}</option>
          <option value="new">＋ 空白の新規ワークスペースを作成（テスト用）</option>
          <option value="manage">年度を管理…</option>
        </select><ChevronDown size={14} /></div>
        <div className="term" aria-label="学期"><button className={term === 'spring' ? 'active' : ''} onClick={() => useStore.setState({ term: 'spring' })}>前期</button>
          <button className={term === 'fall' ? 'active' : ''} onClick={() => useStore.setState({ term: 'fall' })}>後期</button></div>
      </div>
      <div className="spacer" /><span className="offline"><ShieldCheck size={15} />完全オフライン動作中</span>
    </header>
    <aside className="sidebar"><nav aria-label="作業メニュー">{nav.slice(0, 6).map(renderNav)}</nav>
      <nav className="tools" aria-label="管理メニュー">{nav.slice(6).map(renderNav)}</nav>
      <div className="local-state"><Archive size={14} />{busy ? '処理中…' : 'ローカル保存'}</div>
    </aside>
    <main className={'main main-' + page} aria-busy={busy}>{work ? <View key={work.year.id} /> :
      <div className="startup">{busy ? <LoaderCircle className="spin" /> : <button onClick={() => void open()}>再読み込み</button>}</div>}</main>
    {createFormal && <CreateFormalYearDialog close={() => setCreateFormal(false)} />}
    {(error || message) && <div className={'toast' + (error ? ' failed' : '')} role={error ? 'alert' : 'status'}>
      <span>{error || message}</span><button type="button" className="icon ghost" aria-label="通知を閉じる" onClick={() => useStore.setState({ error: '', message: '' })}><X size={17} /></button></div>}
  </div>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
