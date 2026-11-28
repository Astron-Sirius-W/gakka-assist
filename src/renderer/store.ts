import { create } from 'zustand'
import type { Data, Term, Workspace, Year } from '../shared/model'
import type { ExportRequest } from '../shared/io-types'

export type Page = 'timetable' | 'matrix' | 'master' | 'zemi' | 'meeting' | 'roster' | 'annual' | 'transfer' | 'settings'
type State = {
  years: Year[]; work?: Workspace; page: Page; masterTab: number; term: Term; past: Data[]; future: Data[]
  busy: boolean; message: string; error: string
  open(year?: string): Promise<void>
  deleteYear(year: Year): Promise<void>
  accept(work: Workspace, preserveHistory?: boolean): void
  commit(edit: (data: Data) => void): Promise<boolean>
  undo(): Promise<void>; redo(): Promise<void>
  run<T>(action: () => Promise<T>, message?: string): Promise<T | undefined>
  notify(message: string): void
  export(request: ExportRequest): Promise<void>
}
const fault = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': Error: /, '')

export const useStore = create<State>((set, get) => {
  async function history(back: boolean) {
    const { past, future, work } = get()
    const origin = back ? past : future
    if (!work || !origin.length) return
    await get().run(async () => {
      const saved = await window.api.save(work.year.id, work.revision, origin[origin.length - 1])
      set({ work: saved, past: back ? past.slice(0, -1) : [...past, work.data],
        future: back ? [...future, work.data] : future.slice(0, -1) })
    })
  }
  return {
    years: [], page: 'timetable', masterTab: 0, term: 'spring', past: [], future: [], busy: false, message: '', error: '',
    async open(year) {
      await get().run(async () => {
        const years = await window.api.years()
        const selected = year ?? years.find(y => !y.sandbox)?.id ?? years[0]?.id
        if (!selected) throw new Error('ワークスペースがありません。')
        const work = await window.api.read(selected)
        set({ work, years, past: [], future: [] })
      })
    },
    async deleteYear(year) {
      await get().run(async () => {
        const result = await window.api.deleteYear(year.id)
        set({ ...result, past: [], future: [] })
      }, `「${year.label}」を削除しました。`)
    },
    accept(work, preserveHistory = false) {
      const previous = get().work
      set({ work, past: preserveHistory && previous ? [...get().past.slice(-39), previous.data] : [], future: [] })
    },
    async commit(edit) {
      const { work, past } = get()
      if (!work) return false
      return !!await get().run(async () => {
        const data = structuredClone(work.data)
        edit(data)
        const saved = await window.api.save(work.year.id, work.revision, data)
        set({ work: saved, past: [...past.slice(-39), work.data], future: [] })
        return true
      })
    },
    undo: () => history(true), redo: () => history(false),
    async run(action, message = '') {
      if (get().busy) return undefined
      set({ busy: true, error: '', message: '' })
      try {
        const value = await action()
        if (message) set({ message })
        return value
      } catch (e) { set({ error: fault(e) }); return undefined }
      finally { set({ busy: false }) }
    },
    notify(message) { set({ message }) },
    async export(request) {
      const work = get().work
      if (!work) return
      const path = await get().run(() => window.api.exportBook(work.year.id, request))
      if (path) get().notify('出力しました　' + path)
    },
  }
})
