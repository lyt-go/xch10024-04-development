/**
 * 现场归属核对：把手机定位读数与观察点位的业务范围放到同一套规则里。
 *
 * 规则约定（页面、动作和数据层共用，任何一处都不得自行放宽）：
 * 1. 只有「定位误差圆」完全落在「点位业务范围圆」内，这次读数才算确认了该点位；
 * 2. 部分相交、或多处候选同时相交，一律不算确认，必须由值班员人工核对；
 * 3. 范围完全不相交的点位不进入候选，也不能用这次读数登记到访；
 * 4. 同名点位按「点位编号」区分，绝不按名称合并。
 */
import { MODULE_BY_KEY } from '@/data/modules'
import type { EntryRow } from '@/data/types'

export type SiteScope = {
  id: number
  name: string
  code: string
  lat: number
  lon: number
  radius: number
  status: string
  row: EntryRow
}

export type Candidate = {
  site: SiteScope
  distance: number
  overlap: number
  containment: '完全覆盖' | '部分相交' | '不相交'
}

export type PositionFix = {
  lat: number
  lon: number
  accuracy: number
}

export type Coverage = {
  candidates: Candidate[]
  eligible: Candidate[]
  ambiguous: boolean
  reason: string
  basis: string
}

const EARTH_RADIUS = 6371008.8

/** 米制球面距离；同名点位必须靠坐标分开，不能靠名称。 */
export function distanceMetres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function parseCoordinates(text: string): { lat: number; lon: number } | null {
  if (!text) return null
  const numbers = text.match(/-?\d+(\.\d+)?/g)
  if (!numbers || numbers.length < 2) return null
  const lat = Number(numbers[0])
  const lon = Number(numbers[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null
  }
  return { lat, lon }
}

export function parsePrecision(text: string): number | null {
  if (!text) return null
  const match = text.match(/\d+(\.\d+)?/)
  if (!match) return null
  const value = Number(match[0])
  return Number.isFinite(value) && value >= 0 ? value : null
}

export function parseFix(row: EntryRow): PositionFix | null {
  const coordinates = parseCoordinates(String(row['经纬坐标'] ?? ''))
  const accuracy = parsePrecision(String(row['定位精度'] ?? ''))
  if (!coordinates || accuracy === null) return null
  return { ...coordinates, accuracy }
}

export function siteNameOf(row: EntryRow): string {
  return String(row['点位名称'] ?? '')
}

export function siteCodeOf(row: EntryRow): string {
  return String(row['登记编号'] ?? '')
}

export function siteLat(row: EntryRow): number | null {
  const value = Number(row['纬度'])
  return row['纬度'] !== '' && row['纬度'] !== undefined && Number.isFinite(value) ? value : null
}

export function siteLon(row: EntryRow): number | null {
  const value = Number(row['经度'])
  return row['经度'] !== '' && row['经度'] !== undefined && Number.isFinite(value) ? value : null
}

export function siteRadius(row: EntryRow): number | null {
  const value = Number(row['业务范围半径'])
  return Number.isFinite(value) && value > 0 ? value : null
}

/** 只有「已确认」的观察点位才可以承接定位归属与到访登记。 */
export function isSiteConfirmed(row: EntryRow): boolean {
  return String(row.status) === '已确认'
}

export function scopesOfSite(siteRows: EntryRow[]): SiteScope[] {
  return siteRows
    .map((row) => {
      const lat = siteLat(row)
      const lon = siteLon(row)
      const radius = siteRadius(row)
      if (lat === null || lon === null || radius === null) return null
      return {
        id: Number(row.id),
        name: siteNameOf(row),
        code: siteCodeOf(row),
        lat,
        lon,
        radius,
        status: String(row.status),
        row,
      } satisfies SiteScope
    })
    .filter((item): item is SiteScope => item !== null)
}

export function coverageFor(fix: PositionFix, siteRows: EntryRow[]): Coverage {
  const candidates: Candidate[] = []
  for (const site of scopesOfSite(siteRows)) {
    if (!isSiteConfirmed(site.row)) continue
    const distance = distanceMetres(fix, site)
    // 包含关系：距离 + 误差 ≤ 业务半径，误差圆才完全落在业务范围内。
    const containment: Candidate['containment'] =
      distance + fix.accuracy <= site.radius
        ? '完全覆盖'
        : distance <= site.radius + fix.accuracy
          ? '部分相交'
          : '不相交'
    // 完全不相交的点位连候选都不进：这次读数确认不了它。
    if (containment !== '不相交') {
      const overlap = Math.max(0, site.radius + fix.accuracy - distance)
      candidates.push({ site, distance, overlap, containment })
    }
  }
  // 只有唯一一处「完全覆盖」才可以自动核定；多处相交或只是部分相交，都交给值班员。
  const eligible =
    candidates.length === 1 && candidates[0].containment === '完全覆盖' ? candidates : []
  const ambiguous = candidates.length > 0 && eligible.length === 0
  let reason = '本次读数未落入任何已确认点位的业务范围'
  if (eligible.length === 1) {
    reason = ''
  } else if (ambiguous) {
    reason = `${candidates.length} 处点位与本次读数相交，无法仅凭距离判定归属`
  }
  const basis =
    `定位读数 ±${fix.accuracy} 米；` +
    (eligible.length === 1
      ? `误差圆完全落在「${eligible[0].site.name}（${eligible[0].site.code}）」的业务范围内`
      : '误差圆未能唯一完全落入某个点位的业务范围')
  return { candidates, eligible, ambiguous, reason, basis }
}

export function formatDistance(metres: number): string {
  return `${Math.round(metres)} 米`
}

export function formatCandidates(coverage: Coverage): string {
  return coverage.candidates
    .map(
      (item) =>
        `${item.site.name}（${item.site.code}）：中心距 ${formatDistance(item.distance)}，${item.containment}`,
    )
    .join('；')
}

/** 手机读数只负责给结论；结论是「未核定」时绝不自动登记到访。 */
export function resolveOwnership(fix: PositionFix, siteRows: EntryRow[]) {
  const coverage = coverageFor(fix, siteRows)
  if (coverage.eligible.length === 1) {
    const site = coverage.eligible[0].site
    return {
      state: '已核定点位' as const,
      name: site.name,
      code: site.code,
      basis: coverage.basis,
      coverage,
    }
  }
  return {
    state: coverage.ambiguous ? ('待人工核对' as const) : ('未匹配点位' as const),
    name: '',
    code: '',
    basis: coverage.basis,
    coverage,
  }
}

/** 路线页看到的出发安排视图。 */
export type DepartureView = {
  row: EntryRow
  state: '等待' | '可领取' | '已发出' | '已取消'
  hasConflict: boolean
  conflicts: string[]
  meetingName: string
  meetingCode: string
  note: string
}

export function departureView(row: EntryRow): DepartureView {
  const state = String(row['出发状态'] ?? '等待')
  const conflicts = String(row['冲突说明'] ?? '')
    .split(/；|;/)
    .map((item) => item.trim())
    .filter(Boolean)
  return {
    row,
    state: state === '可领取' || state === '已发出' || state === '已取消' ? state : '等待',
    hasConflict: conflicts.length > 0,
    conflicts,
    meetingName: String(row['集合点'] ?? ''),
    meetingCode: String(row['集合点编号'] ?? ''),
    note: String(row['附注'] ?? ''),
  }
}

export function padNumber(value: number, width = 4): string {
  return String(value).padStart(width, '0')
}

export function nextEntryId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

export function fieldValues(key: string, values: Record<string, string>): Record<string, string> {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) return { ...values }
  return Object.fromEntries(meta.fields.map((field) => [field, String(values[field] ?? '').trim()]))
}

export function routeRefsOf(row: EntryRow): string[] {
  return [row['登记编号'], row['路线编号'], String(row.id)]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
}

export function findRoute(routeRows: EntryRow[], ref: string): EntryRow | null {
  const target = ref.trim()
  if (!target) return null
  return (
    routeRows.find((row) =>
      routeRefsOf(row).some((candidate) => candidate === target),
    ) || null
  )
}

export function findVisitForRoute(routeRow: EntryRow | null, visitRows: EntryRow[]): EntryRow | null {
  const refs = routeRow ? routeRefsOf(routeRow) : []
  const confirmed = visitRows.filter((row) => String(row.status) === '已确认')
  return (
    confirmed.find((row) => {
      const link = String(row['关联路线'] ?? '').trim()
      return link !== '' && refs.includes(link)
    }) || null
  )
}

/** 把到访写回路线起点：只认实际点位与点位编号，绝不按同名匹配。 */
export function routeStartFromVisit(routeRow: EntryRow, visitRow: EntryRow): EntryRow {
  return {
    ...routeRow,
    '起始点位': String(visitRow['实际点位'] || visitRow['点位名称'] || ''),
    '起始点位编号': String(visitRow['点位编号'] ?? ''),
    '来源到访': String(visitRow['登记编号'] ?? ''),
  }
}
