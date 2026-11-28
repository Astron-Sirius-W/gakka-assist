import type { Data, RosterTarget, Snapshot, Term, Workspace, Year } from './model'
import type { ExportRequest, ImportPreview, PhotoMap, RosterBookPreview, Template } from './io-types'
import type { SearchResult } from './solver'
import type { BatchMode, BatchResult } from './batch-schedule'
import type { PastedStudent } from './roster-paste'

export interface Api {
  years(): Promise<Year[]>
  read(year: string): Promise<Workspace>
  save(year: string, revision: number, data: Data): Promise<Workspace>
  create(label: string, demo?: boolean): Promise<Workspace>
  createFormalYear(year: string): Promise<Workspace>
  inherit(year: string): Promise<Workspace>
  deleteYear(year: string): Promise<{ years: Year[]; work: Workspace }>
  snapshots(year: string): Promise<Snapshot[]>
  snapshot(year: string, name: string): Promise<Snapshot[]>
  snapshotData(year: string, snapshot: string): Promise<Data>
  backup(): Promise<string | null>
  restore(): Promise<Year[] | null>
  importBook(kind: Template): Promise<ImportPreview | null>
  readRosterBook(): Promise<RosterBookPreview | null>
  importRoster(year: string, revision: number, target: RosterTarget, rows: PastedStudent[]): Promise<{ work: Workspace; count: number }>
  applyImport(year: string, revision: number, group: string): Promise<Workspace>
  exportBook(year: string, request: ExportRequest): Promise<string | null>
  photos(year: string, target: RosterTarget): Promise<PhotoMap>
  selectFolder(): Promise<string | null>
  selectFile(): Promise<string | null>
  selectPhoto(year: string, target: RosterTarget): Promise<string | null>
  droppedPath(file: File): string
  openFile(year: string, record: string, folder: boolean): Promise<void>
  openManual(): Promise<void>
  solve(year: string, term: Term, sections: string[], key?: string): Promise<SearchResult>
  schedule(year: string, term: Term, mode: BatchMode, resetRooms: boolean): Promise<BatchResult>
}
declare global { interface Window { api: Api } }
