import type { Data, RosterTarget, Term } from './model'
import type { StudentImportRow } from './roster-paste'
export type Template = 'teachers' | 'courses' | 'students'
export interface ImportPreview {
  name: string; data: Data; notes: string[]; kind: Template
}
export interface RosterBookPreview { name: string; rows: StudentImportRow[] }
export type ExportRequest =
  | { kind: 'annual' | 'teacher-xlsx' | 'teacher-pdf' }
  | { kind: 'matrix'; term: Term }
  | { kind: 'zemi-xlsx' | 'zemi-pdf'; groupId: string; term: Term; start: string; end: string }
  | { kind: 'attendance-xlsx' | 'attendance-pdf'; target: RosterTarget; template: 1 | 2 }
  | { kind: 'timeline'; groupId?: string }
  | { kind: 'template'; template: Template }
export type PhotoMap = Record<string, string>
