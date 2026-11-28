import { useEffect, useId } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertTriangle, CircleX, X } from 'lucide-react'

export function Heading({ title, detail, actions }: { title: string; detail?: string; actions?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>
    {actions && <div className="actions">{actions}</div>}</header>
}
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>
}
export function Tabs({ labels, value, set }: { labels: string[]; value: number; set: (i: number) => void }) {
  return <div className="tabs" role="tablist">{labels.map((s, i) =>
    <button key={s} type="button" role="tab" aria-selected={i === value} className={i === value ? 'active' : ''} onClick={() => set(i)}>{s}</button>)}</div>
}
export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={'field' + (wide ? ' wide' : '')}><span>{label}</span>{children}</label>
}
export function Check({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={value} onChange={e => set(e.target.checked)} />{label}</label>
}
export function Pick({ options, value, set, label }: { options: [string, string][]; value: string; set: (v: string) => void; label?: string }) {
  return <select aria-label={label} value={value} onChange={e => set(e.target.value)}>{options.map(([key, name]) =>
    <option key={key} value={key}>{name}</option>)}</select>
}
export function Multi({ options, value, set }: { options: [string, string][]; value: string[]; set: (v: string[]) => void }) {
  return <div className="multi">{options.map(([key, name]) => <Check key={key} label={name} value={value.includes(key)}
    set={v => set(v ? [...value, key] : value.filter(x => x !== key))} />)}{!options.length && <span className="muted">選択できる項目がありません</span>}</div>
}
export function Dialog({ title, close, children, submit, label = '保存', secondary, large }: {
  title: string; close: () => void; children: ReactNode; submit?: () => void; label?: string; secondary?: ReactNode; large?: boolean
}) {
  const titleId = useId()
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close])
  const onSubmit = (e: FormEvent) => { e.preventDefault(); submit?.() }
  return <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
    <form className={'dialog' + (large ? ' dialog-large' : '')} role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={onSubmit}>
      <header><h2 id={titleId}>{title}</h2><button className="icon ghost" type="button" aria-label="閉じる" onClick={close}><X size={19} /></button></header>
      <div className="dialog-content">{children}</div>
      <footer>{secondary}<div className="spacer" /><button type="button" onClick={close}>{submit ? 'キャンセル' : '閉じる'}</button>
        {submit && <button className="primary" type="submit">{label}</button>}</footer>
    </form>
  </div>
}
export function Confirm({ title, message, close, apply }: { title: string; message: string; close: () => void; apply: () => void }) {
  return <Dialog title={title} close={close} submit={apply} label="実行する"><p>{message}</p></Dialog>
}
export function Level({ level }: { level: 'error' | 'warning' }) {
  return level === 'error' ? <CircleX size={15} className="error-text" /> : <AlertTriangle size={15} className="warning-text" />
}
export const parseList = (text: string) => [...new Set(text.split(/[,、，\n]/).map(s => s.trim()).filter(Boolean))]
