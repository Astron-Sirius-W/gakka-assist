import Database from 'better-sqlite3'
import { blank, canDeleteYear, id, inherit, normalizeStudentGrades, TABLES } from '../shared/model'
import type { Data, EntityTable, RosterTarget, Snapshot, Workspace, Year } from '../shared/model'
import { addRosterStudents } from '../shared/roster-paste'
import type { PastedStudent } from '../shared/roster-paste'
import { searchableColumns } from './schema'

const tables = Object.entries(TABLES) as [EntityTable, string][]
type Db = InstanceType<typeof Database>
type YearRow = {
  id: string; label: string; is_sandbox: number; is_archived: number; periods_json: string; span_minutes: number; revision: number
}
const deserialize = <T>(json: string) => JSON.parse(json) as T
const serialize = (value: unknown) => JSON.stringify(value)
const yearFrom = (y: YearRow): Year => ({ id: y.id, label: y.label, sandbox: !!y.is_sandbox, archived: !!y.is_archived })
const localYear = () => {
  const date = new Date()
  return String(date.getFullYear() - Number(date.getMonth() < 3))
}
const VERSION = 4
function introduced(key: EntityTable) {
  return key === 'attendanceRosters' || key === 'rosterStudents' ? 4 : key === 'timeBandRules' ? 3 : 1
}

export class Store {
  private db: Db

  constructor(path: string) {
    this.db = new Database(path)
    this.db.pragma('foreign_keys = ON')
    const version = Number(this.db.pragma('user_version', { simple: true }))
    if (version >= 0 && version < VERSION) this.migrate(version)
    else if (version !== VERSION) throw new Error('このデータベースのバージョンには対応していません。')
    this.db.pragma('journal_mode = WAL')
    if (!this.list().length) {
      const year = localYear()
      this.createFormalYear(year)
    }
  }

  private migrate(version: number) {
    this.db.transaction(() => {
      if (version === 0) this.db.exec(`
        CREATE TABLE academic_years (
          id TEXT PRIMARY KEY, label TEXT NOT NULL, is_sandbox INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0, periods_json TEXT NOT NULL CHECK(json_valid(periods_json)),
          span_minutes INTEGER NOT NULL DEFAULT 450, revision INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE snapshots (
          id TEXT PRIMARY KEY, academic_year_id TEXT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
          name TEXT NOT NULL, created_at TEXT NOT NULL, payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
        );
        CREATE INDEX snapshots_by_year ON snapshots(academic_year_id, created_at);
      `)
      for (const [key, table] of tables) {
        const isNew = version < introduced(key)
        if (isNew) this.db.exec(`
          CREATE TABLE ${table} (
            academic_year_id TEXT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
            id TEXT NOT NULL, position INTEGER NOT NULL, record_json TEXT NOT NULL CHECK(json_valid(record_json)),
            PRIMARY KEY (academic_year_id, id)
          );
          CREATE INDEX ${table}_order ON ${table}(academic_year_id, position);
        `)
        if (version < 2 || isNew) this.db.exec(searchableColumns(key, table))
        else if (key === 'courses' && version < 3) this.db.exec(searchableColumns(key, table, ['preferred_time_band']))
        else if (key === 'students') this.db.exec(searchableColumns(key, table,
          [...(version < 3 ? ['photo_path'] : []), 'meeting_interval', 'meeting_start_week']))
      }
      this.db.pragma(`user_version = ${VERSION}`)
    })()
  }

  list(): Year[] {
    return (this.db.prepare('SELECT * FROM academic_years ORDER BY is_sandbox, id DESC').all() as YearRow[]).map(yearFrom)
  }

  read(yearId: string): Workspace {
    const row = this.db.prepare('SELECT * FROM academic_years WHERE id = ?').get(yearId) as YearRow | undefined
    if (!row) throw new Error('指定された年度が見つかりません。')
    const data = blank()
    data.periods = deserialize(row.periods_json)
    data.spanMinutes = row.span_minutes
    for (const [key, table] of tables) {
      const records = this.db.prepare(`SELECT record_json FROM ${table} WHERE academic_year_id = ? ORDER BY position`)
        .all(yearId) as { record_json: string }[]
      Object.assign(data, { [key]: records.map(r => deserialize(r.record_json)) })
    }
    return { year: yearFrom(row), data: normalizeStudentGrades(data), revision: row.revision }
  }

  private insertYear(year: Year, data: Data, revision = 0) {
    this.db.prepare('INSERT INTO academic_years VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(year.id, year.label, Number(year.sandbox), Number(year.archived), serialize(data.periods), data.spanMinutes, revision)
    this.writeRecords(year.id, data)
  }

  private writeRecords(yearId: string, data: Data) {
    for (const [key, table] of tables) {
      this.db.prepare(`DELETE FROM ${table} WHERE academic_year_id = ?`).run(yearId)
      this.appendRecords(yearId, table, data[key])
    }
  }

  private appendRecords(yearId: string, table: string, records: readonly { id: string }[], start = 0) {
    const insert = this.db.prepare(`INSERT INTO ${table}(academic_year_id, id, position, record_json) VALUES (?, ?, ?, ?)`)
    records.forEach((value, index) => insert.run(yearId, value.id, start + index, serialize(value)))
  }

  importRoster(yearId: string, revision: number, target: RosterTarget, rows: PastedStudent[]) {
    return this.db.transaction(() => {
      const work = this.read(yearId)
      if (work.revision !== revision) throw new Error('年度データが更新されています。再表示してから編集してください。')
      if (target.kind !== 'zemi' && target.kind !== 'roster') throw new Error('取り込み先の名簿を選択してください。')
      const key = target.kind === 'zemi' ? 'students' : 'rosterStudents'
      const start = work.data[key].length
      const count = addRosterStudents(work.data, target, rows)
      if (count) {
        this.appendRecords(yearId, TABLES[key], work.data[key].slice(start), start)
        this.db.prepare('UPDATE academic_years SET revision = revision + 1 WHERE id = ?').run(yearId)
        work.revision++
      }
      return { work, count }
    }).immediate()
  }

  create(yearId: string, label: string, sandbox = false, data = blank()): Workspace {
    if (!label.trim() || !sandbox && !/^\d{4}$/.test(yearId)) throw new Error('有効な年度と名称を入力してください。')
    if (this.list().some(y => y.id === yearId)) throw new Error('この年度はすでに存在します。')
    this.db.transaction(() => this.insertYear({ id: yearId, label: label.trim(), sandbox, archived: false }, data))()
    return this.read(yearId)
  }

  createFormalYear(year: string) {
    const yearId = year.normalize('NFKC').trim()
    if (!/^[1-9]\d{3}$/.test(yearId)) throw new Error('年度を西暦 4 桁で入力してください。')
    return this.create(yearId, yearId + '年度')
  }

  save(yearId: string, revision: number, data: Data): Workspace {
    this.db.transaction(() => {
      if (!Array.isArray(data.periods) || !Number.isFinite(data.spanMinutes) || data.spanMinutes <= 0) throw new Error('時限設定を確認してください。')
      const updated = this.db.prepare(`
        UPDATE academic_years SET periods_json = ?, span_minutes = ?, revision = revision + 1
        WHERE id = ? AND revision = ?
      `).run(serialize(data.periods), data.spanMinutes, yearId, revision)
      if (!updated.changes) throw new Error('年度データが更新されています。再表示してから編集してください。')
      this.writeRecords(yearId, data)
    })()
    return this.read(yearId)
  }

  inherit(yearId: string) {
    const source = this.read(yearId)
    if (source.year.sandbox) throw new Error('テスト用ワークスペースは年度引き継ぎの対象外です。')
    const year = String(Number(yearId) + 1)
    return this.create(year, year + '年度', false, inherit(source.data))
  }

  deleteYear(yearId: string) {
    return this.db.transaction(() => {
      const years = this.list()
      const year = years.find(item => item.id === yearId)
      if (!year) throw new Error('指定された年度が見つかりません。')
      if (!canDeleteYear(year, years)) throw new Error('最後の正式年度は削除できません。')
      const remaining = years.filter(item => item.id !== yearId)
      const next = remaining.find(item => !item.sandbox)!
      this.db.prepare('DELETE FROM academic_years WHERE id = ?').run(yearId)
      return { years: remaining, work: this.read(next.id) }
    }).immediate()
  }

  snapshots(yearId: string): Snapshot[] {
    return this.db.prepare('SELECT id, name, created_at AS created FROM snapshots WHERE academic_year_id = ? ORDER BY created_at DESC')
      .all(yearId) as Snapshot[]
  }

  snapshot(yearId: string, name: string) {
    if (!name.trim()) throw new Error('スナップショット名を入力してください。')
    this.db.transaction(() => {
      const current = this.read(yearId)
      this.db.prepare('INSERT INTO snapshots VALUES (?, ?, ?, ?, ?)')
        .run(id(), yearId, name.trim(), new Date().toISOString(), serialize(current.data))
    })()
    return this.snapshots(yearId)
  }

  snapshotData(yearId: string, snapshotId: string) {
    const row = this.db.prepare('SELECT payload_json FROM snapshots WHERE id = ? AND academic_year_id = ?')
      .get(snapshotId, yearId) as { payload_json: string } | undefined
    if (!row) throw new Error('スナップショットが見つかりません。')
    return normalizeStudentGrades(Object.assign(blank(), deserialize<Data>(row.payload_json)))
  }

  backup(path: string) { return this.db.backup(path) }

  restore(path: string) {
    const original = new Database(path, { readonly: true, fileMustExist: true })
    try {
      const version = Number(original.pragma('user_version', { simple: true }))
      if (version < 1 || version > VERSION || original.pragma('quick_check', { simple: true }) !== 'ok' ||
          (original.pragma('foreign_key_check') as unknown[]).length) throw new Error('対応する正常なバックアップを選んでください。')
      const years = original.prepare('SELECT * FROM academic_years').all() as YearRow[]
      if (!years.some(y => !y.is_sandbox)) throw new Error('正式年度が含まれていません。')
      this.db.transaction(() => {
        this.db.exec('DELETE FROM academic_years')
        const snapshots = original.prepare('SELECT * FROM snapshots').all() as {
          id: string; academic_year_id: string; name: string; created_at: string; payload_json: string
        }[]
        for (const y of years) {
          const data = blank()
          data.periods = deserialize(y.periods_json); data.spanMinutes = y.span_minutes
          for (const [key, table] of tables) {
            if (version < introduced(key)) continue
            const records = original.prepare(`SELECT record_json FROM ${table} WHERE academic_year_id = ? ORDER BY position`)
              .all(y.id) as { record_json: string }[]
            Object.assign(data, { [key]: records.map(r => deserialize(r.record_json)) })
          }
          this.insertYear(yearFrom(y), normalizeStudentGrades(data), y.revision + 1)
        }
        const insert = this.db.prepare('INSERT INTO snapshots VALUES (?, ?, ?, ?, ?)')
        for (const row of snapshots) {
          deserialize<Data>(row.payload_json)
          insert.run(row.id, row.academic_year_id, row.name, row.created_at, row.payload_json)
        }
      })()
    } finally { original.close() }
    return this.list()
  }

  close() { this.db.close() }
}
