import type { EntityTable } from '../shared/model'

type Columns = Record<string, string>
const columns: Record<EntityTable, Columns> = {
  teachers: { code: 'code', name: 'name', furigana: 'furigana', role: 'role', is_full_time: 'fullTime',
    quota_standard: 'quota', enforce_7_5h: 'enforceSpan', max_period_default: 'maxPeriod', max_period_exceptions_json: 'maxExceptions',
    preferred_off_days_json: 'offDays', notes: 'notes' },
  availability: { teacher_id: 'teacherId', term: 'term', day_of_week: 'day', period: 'period', status: 'status', label: 'label' },
  rooms: { room_code: 'code', name: 'name', floor: 'floor', capacity: 'capacity', has_projector: 'projector', has_blackout: 'blackout',
    has_pc: 'pc', wifi_strength: 'wifi', adjacent_room_ids_json: 'adjacent', notes: 'notes' },
  courses: { term: 'term', name: 'name', category: 'category', target_grade: 'grade', koma_length: 'length',
    required_teachers: 'teacherCount', required_rooms: 'roomCount', is_required: 'required', is_inactive: 'inactive',
    priority_step: 'phase', req_blackout: 'blackout', req_pc: 'pc', exclude_weak_wifi: 'weakWifi',
    preferred_room_ids_json: 'preferredRooms', tags_json: 'tags', room_notes: 'roomNotes', preferred_time_band: 'preferredBand' },
  sections: { course_id: 'courseId', suffix: 'suffix', sync_group_id: 'sync', ura_pair_section_id: 'pairId', is_locked: 'locked',
    required_teachers: 'teacherCount', is_inactive: 'inactive' },
  assignments: { section_id: 'sectionId', teacher_id: 'teacherId', role_mark: 'role' },
  entries: { term: 'term', section_id: 'sectionId', day_of_week: 'day', start_period: 'period', koma_length: 'length',
    room_ids_json: 'roomIds', is_locked: 'locked' },
  groups: { name: 'name', advisor_teacher_id: 'teacherId', photo_dir_path: 'photoDir' },
  students: { zemi_group_id: 'groupId', student_no: 'number', name: 'name', furigana: 'furigana', grade: 'grade',
    tags_json: 'tags', photo_filename: 'photoFilename', photo_path: 'photoPath', preferred_slots_json: 'preferred', weekly_koma: 'length', is_archived: 'archived',
    meeting_interval: 'meetingInterval', meeting_start_week: 'meetingStartWeek' },
  overrides: { zemi_group_id: 'groupId', date_str: 'date', is_holiday: 'holiday', remark: 'remark' },
  zemi: { zemi_group_id: 'groupId', date_str: 'date', start_period: 'period', koma_length: 'length', entry_type: 'type',
    student_ids_json: 'studentIds', custom_label: 'label' },
  milestones: { zemi_group_id: 'groupId', sort_order: 'order', label: 'label', due_date_hint: 'due' },
  files: { student_id: 'studentId', milestone_id: 'milestoneId', display_name: 'name', local_file_path: 'path',
    status: 'status', memo: 'memo', updated_at: 'updated' },
  meetings: { term: 'term', title: 'title', day_of_week: 'day', date_str: 'date', start_period: 'period', duration_periods: 'length',
    room_id: 'roomId', required_teacher_ids_json: 'required', optional_teacher_ids_json: 'optional' },
  timeBandRules: { term: 'term', target_grade: 'grade', koma_length: 'length', category_filter: 'category', preferred_band: 'band',
    custom_periods_json: 'periods', severity: 'severity', is_enabled: 'enabled' },
  attendanceRosters: { name: 'name', course_id: 'courseId', photo_dir_path: 'photoDir', notes: 'notes' },
  rosterStudents: { roster_id: 'rosterId', student_no: 'number', name: 'name', furigana: 'furigana', grade: 'grade',
    photo_filename: 'photoFilename', photo_path: 'photoPath', memo: 'memo' },
}
const integer = new Set(['is_full_time', 'enforce_7_5h', 'max_period_default', 'period', 'floor', 'capacity', 'has_projector',
  'has_blackout', 'has_pc', 'target_grade', 'koma_length', 'required_teachers', 'required_rooms', 'is_required', 'is_inactive',
  'priority_step', 'req_blackout', 'req_pc', 'exclude_weak_wifi', 'is_locked', 'start_period', 'weekly_koma', 'is_archived',
  'is_holiday', 'sort_order', 'duration_periods', 'is_enabled', 'meeting_interval', 'meeting_start_week'])
const unique: Partial<Record<EntityTable, string[]>> = {
  availability: ['teacher_id', 'term', 'day_of_week', 'period'], assignments: ['section_id', 'teacher_id'],
  overrides: ['zemi_group_id', 'date_str'],
  rosterStudents: ['roster_id', 'student_no'],
}
const lookup: Partial<Record<EntityTable, string[]>> = {
  courses: ['term', 'category'], entries: ['term', 'day_of_week', 'start_period'], zemi: ['zemi_group_id', 'date_str'],
  milestones: ['zemi_group_id', 'sort_order'], files: ['student_id', 'milestone_id'],
}

export function searchableColumns(key: EntityTable, table: string, only?: string[]) {
  const fields = Object.entries(columns[key]).filter(([name]) => !only || only.includes(name)).map(([name, field]) => {
    const type = name === 'quota_standard' ? 'REAL' : integer.has(name) ? 'INTEGER' : 'TEXT'
    return `ALTER TABLE ${table} ADD COLUMN ${name} ${type} GENERATED ALWAYS AS (json_extract(record_json, '$.${field}')) VIRTUAL;`
  })
  for (const [names, isUnique] of (only ? [] : [[unique[key], true], [lookup[key], false]] as const)) {
    if (names) fields.push(`CREATE ${isUnique ? 'UNIQUE ' : ''}INDEX ${table}_${isUnique ? 'key' : 'lookup'} ON ${table}(academic_year_id, ${names.join(', ')});`)
  }
  return fields.join('\n')
}
