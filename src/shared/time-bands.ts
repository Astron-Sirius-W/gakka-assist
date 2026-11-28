import type { Course, Data, Period, Term, TimeBand, TimeBandRule } from './model'

export const BAND_NAMES = { morning: '午前（1–2限）', afternoon: '午後（3–6限）', custom: '時限を指定' }
export const BAND_TERMS = { both: '前期・後期', spring: '前期', fall: '後期' }

export function applicableBands(data: Data, course: Course, term: Term) {
  return data.timeBandRules.filter(r => r.enabled && (r.term === term || r.term === 'both') &&
    (r.grade === null || r.grade === course.grade) && (r.length === null || r.length === course.length) &&
    (!r.category || r.category === course.category))
}

export function outsideBand(block: Period[], band: TimeBand, periods: number[] = []) {
  if (!block.length) return false
  const allowed = band === 'morning' ? [1, 2] : band === 'afternoon' ? [3, 4, 5, 6] : periods
  return block.some(p => !allowed.includes(p.id))
}

export function bandTitle(rule: TimeBandRule, periods: Period[]) {
  const grade = rule.grade === null ? '全学年' : `${rule.grade}年次`
  const length = rule.length === null ? '全コマ数' : rule.length === 1 ? '1コマ' : '2コマ連続'
  const band = rule.band === 'custom' ? periods.filter(p => rule.periods.includes(p.id)).map(p => p.label).join('・') : BAND_NAMES[rule.band]
  return `${grade}・${length}${rule.category ? '・' + rule.category : ''} → ${band}`
}
