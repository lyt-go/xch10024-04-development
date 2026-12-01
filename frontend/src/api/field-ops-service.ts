/**
 * 现场到访的本地业务动作：先留笔记，再核对定位归属，最后登记到访。
 * 所有写操作都经过 local-store 落盘，刷新或离线重开仍能查到。
 */
import { listRows, saveRows } from '@/data/local-store'
import { moduleMeta } from '@/data/modules'
import type { ActionResult, EntryRow } from '@/data/types'
import {
  coverageFor,
  departureView,
  fieldValues,
  findRoute,
  findVisitForRoute,
  formatCandidates,
  nextEntryId,
  padNumber,
  parseFix,
  resolveOwnership,
  routeRefsOf,
  routeStartFromVisit,
  siteCodeOf,
  siteNameOf,
  type Coverage,
  type PositionFix,
} from '@/domain/field-ops'

export type NoteDraftInput = {
  记录地点: string
  观察主题: string
  记录人员: string
  笔记内容: string
  关联操作编号?: string
  负责人?: string
}

export type LocationInput = {
  定位时刻: string
  经纬坐标: string
  定位精度: string
  操作编号?: string
  负责人?: string
}

export type VisitInput = {
  观察人员: string
  到访时刻?: string
  关联路线?: string
  负责人?: string
}

export type FieldResult = ActionResult & {
  operationCode?: string
  code?: string
  noteCode?: string
  locationCode?: string
  visitCode?: string
  state?: string
  candidates?: string[]
  items?: EntryRow[]
}

export function nowText(): string {
  const date = new Date()
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function entryValues(key: string, values: Record<string, string>): Record<string, string> {
  return fieldValues(key, values)
}

function saveEntry(key: string, entry: EntryRow): void {
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === Number(entry.id))
  const next = index >= 0 ? rows.map((row, i) => (i === index ? entry : row)) : [...rows, entry]
  saveRows(key, next)
}

function rowOf(key: string, id: number): EntryRow | null {
  return listRows(key).find((row) => Number(row.id) === Number(id)) || null
}

function codeOf(key: string, id: number, prefix: string): string {
  return `${prefix}-${padNumber(id)}`
}

function newOperationCode(): string {
  let max = 0
  for (const key of ['location', 'note', 'visit']) {
    for (const row of listRows(key)) {
      const match = String(row['操作编号'] ?? '').match(/OP-(\d+)/)
      if (match) max = Math.max(max, Number(match[1]))
    }
  }
  return `OP-${padNumber(max + 1)}`
}

function noteForOperation(operationCode: string): EntryRow | null {
  if (!operationCode) return null
  const notes = listRows('note').filter((row) => String(row['关联操作编号'] ?? '') === operationCode)
  return notes.sort((a, b) => Number(b.id) - Number(a.id))[0] || null
}

function syncNoteVisit(operationCode: string, visitCode: string): void {
  const notes = listRows('note')
  const next = notes.map((row) =>
    String(row['关联操作编号'] ?? '') === operationCode ? { ...row, '关联到访': visitCode } : row,
  )
  if (next.some((row, i) => row !== notes[i])) saveRows('note', next)
}

function appendCheckNote(row: EntryRow, text: string): string {
  const previous = String(row['核对说明'] ?? '').trim()
  return previous ? `${previous}；${text}` : text
}

function buildLocationRow(
  id: number,
  values: Record<string, string>,
  operationCode: string,
  noteCode: string,
): EntryRow {
  const base = entryValues('location', values)
  const fix = parseFix({ ...base, id, status: '', pending: false, abnormal: false })
  const coverage: Coverage = fix
    ? coverageFor(fix, listRows('site'))
    : { candidates: [], eligible: [], ambiguous: false, reason: '定位读数不完整', basis: '定位读数不完整' }
  const resolved = {
    state: fix ? '未核对' : '未匹配点位',
    name: '',
    code: '',
    basis: coverage.basis,
  }
  return {
    id,
    ...base,
    '归属状态': resolved.state,
    '归属点位': resolved.name,
    '归属点位编号': resolved.code,
    '定位依据': resolved.basis,
    '候选点位': formatCandidates(coverage),
    '核对说明': coverage.reason,
    '操作编号': operationCode,
    '关联笔记': noteCode,
    '关联到访': '',
    status: '待确认',
    pending: true,
    abnormal: false,
  }
}

/** 第一步：手工观察先存成本机草稿，并生成这次现场操作的编号。 */
export function saveNoteDraft(input: NoteDraftInput): FieldResult {
  const values = entryValues('note', {
    记录地点: input.记录地点 ?? '',
    观察主题: input.观察主题 ?? '',
    记录人员: input.记录人员 ?? '',
    笔记内容: input.笔记内容 ?? '',
    关联操作编号: input.关联操作编号 ?? '',
    本机草稿: '是',
    负责人: input.负责人 ?? input.记录人员 ?? '',
  })
  const missing = ['记录地点', '观察主题', '记录人员', '笔记内容'].filter((field) => !values[field])
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const operationCode = values['关联操作编号'] || newOperationCode()
  const id = nextEntryId(listRows('note'))
  const note: EntryRow = {
    id,
    ...values,
    '关联操作编号': operationCode,
    '关联到访': '',
    '本机草稿': '是',
    '登记编号': codeOf('note', id, 'NOTE'),
    status: '草稿',
    pending: true,
    abnormal: false,
  }
  saveEntry('note', note)
  return {
    ok: true,
    message: `现场笔记已保存为本机草稿（${note['登记编号']}），操作编号 ${operationCode}`,
    noteCode: String(note['登记编号']),
    operationCode,
  }
}

/** 第二步：手机定位回调到达，挂到同一次现场操作上，并按不确定范围给归属结论。 */
export function createLocation(input: LocationInput): FieldResult {
  const meta = moduleMeta('location')
  const values = entryValues('location', {
    定位时刻: input.定位时刻 ?? nowText(),
    经纬坐标: input.经纬坐标 ?? '',
    定位精度: input.定位精度 ?? '',
    操作编号: input.操作编号 ?? '',
    负责人: input.负责人 ?? '',
  })
  const fix = parseFix({ ...values, id: 0, status: '', pending: false, abnormal: false })
  if (!fix) {
    return { ok: false, message: '定位记录缺少可用的经纬坐标或定位精度' }
  }
  const operationCode = values['操作编号'] || newOperationCode()
  const id = nextEntryId(listRows('location'))
  const note = noteForOperation(operationCode)
  const row = buildLocationRow(
    id,
    values,
    operationCode,
    note ? String(note['登记编号']) : '',
  )
  const resolved = resolveOwnership(fix, listRows('site'))
  row['归属状态'] = resolved.state
  row['归属点位'] = resolved.name
  row['归属点位编号'] = resolved.code
  row['定位依据'] = resolved.basis
  row['候选点位'] = formatCandidates(resolved.coverage)
  row['核对说明'] = resolved.coverage.reason
  row['登记编号'] = codeOf('location', id, 'LOCA')
  saveEntry('location', row)
  return {
    ok: true,
    message:
      resolved.state === '已核定点位'
        ? `定位记录已登记，归属已核定：${resolved.name}（${resolved.code}）`
        : `定位记录已登记，归属${resolved.state}：${resolved.coverage.reason}`,
    code: String(row['登记编号']),
    operationCode,
    state: resolved.state,
    candidates: resolved.coverage.candidates.map((item) => `${item.site.name}（${item.site.code}）`),
  }
}

export type LocationCoverage = {
  row: EntryRow | null
  fix: PositionFix | null
  coverage: Coverage | null
}

/** 供页面展示候选点位：同名点位一律带上点位编号。 */
export function coverageOfLocation(id: number): LocationCoverage {
  const row = rowOf('location', id)
  const fix = row ? parseFix(row) : null
  if (!row || !fix) return { row, fix, coverage: null }
  return { row, fix, coverage: coverageFor(fix, listRows('site')) }
}

function applyCoverage(row: EntryRow, fix: PositionFix, history: string): EntryRow {
  const resolved = resolveOwnership(fix, listRows('site'))
  const coverage = resolved.coverage
  return {
    ...row,
    '归属状态': resolved.state,
    '归属点位': resolved.name,
    '归属点位编号': resolved.code,
    '定位依据': resolved.basis,
    '候选点位': formatCandidates(coverage),
    '核对说明': appendCheckNote(row, history || coverage.reason),
    status: '待确认',
    pending: true,
  }
}

/** 值班员重新核对：只按不确定范围算，不做「近一点就算」的推断。 */
export function checkOwnership(id: number): FieldResult {
  const row = rowOf('location', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的定位记录` }
  const fix = parseFix(row)
  if (!fix) return { ok: false, message: '这条定位记录缺少可用的经纬坐标或定位精度' }
  const resolved = resolveOwnership(fix, listRows('site'))
  const updated = applyCoverage(row, fix, '归属核对')
  saveEntry('location', updated)
  if (resolved.state === '已核定点位') {
    return {
      ok: true,
      message: `归属核对完成：已核定点位 ${resolved.name}（${resolved.code}），${resolved.basis}`,
      state: resolved.state,
    }
  }
  const candidateText = formatCandidates(resolved.coverage) || '无相交点位'
  return {
    ok: true,
    message: `归属${resolved.state}：${resolved.coverage.reason}（候选：${candidateText}）`,
    state: resolved.state,
    candidates: resolved.coverage.candidates.map((item) => `${item.site.name}（${item.site.code}）`),
  }
}

/** 核对失败后，从定位记录重新打开同一笔操作再处理。 */
export function reopenOperation(id: number): FieldResult {
  const row = rowOf('location', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的定位记录` }
  const visitCode = String(row['关联到访'] ?? '')
  const visit = visitCode ? listRows('visit').find((item) => String(item['登记编号'] ?? '') === visitCode) : null
  if (visit && String(visit.status) === '已确认') {
    return { ok: false, message: `这笔操作已登记到访（回执 ${visitCode}），不能重复重开` }
  }
  const fix = parseFix(row)
  if (!fix) return { ok: false, message: '这条定位记录缺少可用的经纬坐标或定位精度' }
  const coverage = coverageFor(fix, listRows('site'))
  const updated: EntryRow = {
    ...row,
    '归属状态': coverage.ambiguous ? '待人工核对' : '未匹配点位',
    '归属点位': '',
    '归属点位编号': '',
    '候选点位': formatCandidates(coverage),
    '核对说明': appendCheckNote(row, '值班员重新打开这笔操作，等待更正读数或人工核定'),
    '关联到访': '',
    status: '待确认',
    pending: true,
  }
  saveEntry('location', updated)
  return {
    ok: true,
    message: `已重新打开操作 ${row['操作编号']}；${coverage.reason}`,
    code: String(row['登记编号']),
    operationCode: String(row['操作编号'] ?? ''),
    state: String(updated['归属状态']),
  }
}

/** 更正为有效读数后重新核定；原来的读数保留在核对说明里。 */
export function correctLocation(
  id: number,
  input: { 经纬坐标?: string; 定位精度?: string; 定位时刻?: string },
): FieldResult {
  const row = rowOf('location', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的定位记录` }
  const oldText = `${row['经纬坐标']}（±${row['定位精度']} 米）`
  const next: EntryRow = {
    ...row,
    '经纬坐标': input.经纬坐标?.trim() || String(row['经纬坐标'] ?? ''),
    '定位精度': input.定位精度?.trim() || String(row['定位精度'] ?? ''),
    '定位时刻': input.定位时刻?.trim() || String(row['定位时刻'] ?? ''),
  }
  const fix = parseFix(next)
  if (!fix) return { ok: false, message: '更正后的定位记录缺少可用的经纬坐标或定位精度' }
  const newText = `${next['经纬坐标']}（±${next['定位精度']} 米）`
  const updated = applyCoverage(next, fix, `更正读数：原 ${oldText}，更正为 ${newText}`)
  saveEntry('location', updated)
  if (updated['归属状态'] === '已核定点位') {
    return {
      ok: true,
      message: `读数已更正，归属已核定：${updated['归属点位']}（${updated['归属点位编号']}）`,
      state: String(updated['归属状态']),
    }
  }
  return {
    ok: true,
    message: `读数已更正，归属仍${updated['归属状态']}：${updated['核对说明']}；候选：${updated['候选点位'] || '无'}`,
    state: String(updated['归属状态']),
  }
}

/**
 * 值班员按现场证据人工核定。必须给出核对说明，且所选点位必须与本次读数相交；
 * 与读数完全不相交的点位，不能用这次读数确认。
 */
export function confirmOwnership(id: number, siteCode: string, reason: string): FieldResult {
  const row = rowOf('location', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的定位记录` }
  const fix = parseFix(row)
  if (!fix) return { ok: false, message: '这条定位记录缺少可用的经纬坐标或定位精度' }
  const coverage = coverageFor(fix, listRows('site'))
  const candidate = coverage.candidates.find((item) => item.site.code === siteCode.trim())
  if (!candidate) {
    return { ok: false, message: '该点位与本次定位读数完全不相交，不能用这次读数确认' }
  }
  if (!candidate.site.status.includes('已确认')) {
    return { ok: false, message: '只有已确认的观察点位才能承接到访' }
  }
  const noteText = reason.trim()
  if (!noteText) {
    return { ok: false, message: '人工核定必须写明核对依据（例如现场笔记），不能只凭距离' }
  }
  if (/仅凭距离|只看距离|距离更近|距离最近|距离最短/.test(noteText)) {
    return { ok: false, message: '不能仅凭距离更近就认定归属，请写明现场核对依据' }
  }
  const updated: EntryRow = {
    ...row,
    '归属状态': '人工核定到点位',
    '归属点位': candidate.site.name,
    '归属点位编号': candidate.site.code,
    '定位依据': `值班员人工核对：${noteText}；本次读数±${fix.accuracy} 米，候选 ${formatCandidates(coverage)}`,
    '候选点位': formatCandidates(coverage),
    '核对说明': appendCheckNote(row, `人工核定：${noteText}`),
    status: '待确认',
    pending: true,
  }
  saveEntry('location', updated)
  return {
    ok: true,
    message: `已人工核定归属：${candidate.site.name}（${candidate.site.code}）`,
    state: '人工核定到点位',
  }
}

function ownershipIntervals(row: EntryRow): { name: string; code: string; basis: string } | null {
  const state = String(row['归属状态'] ?? '')
  const code = String(row['归属点位编号'] ?? '').trim()
  if (!['已核定点位', '人工核定到点位'].includes(state) || !code) return null
  const site = listRows('site').find((item) => siteCodeOf(item) === code)
  if (!site || !String(site.status).includes('已确认')) return null
  return {
    name: siteNameOf(site),
    code,
    basis: String(row['定位依据'] ?? ''),
  }
}

/** 第三步：只有归属核定后才允许登记到访；同一操作重复提交只保留一条确认记录。 */
export function registerVisit(locationId: number, input: VisitInput): FieldResult {
  const location = rowOf('location', locationId)
  if (!location) return { ok: false, message: `没有找到编号为 ${locationId} 的定位记录` }
  if (String(location.status) === '已撤回') {
    return { ok: false, message: '这条定位记录已撤回，不能登记到访' }
  }
  const ownership = ownershipIntervals(location)
  if (!ownership) {
    return {
      ok: false,
      message: '点位归属尚未核定，不能登记到访；请先核对（更正读数或人工核定）',
    }
  }
  const operationCode = String(location['操作编号'] ?? '')
  if (!operationCode) return { ok: false, message: '这条定位记录缺少操作编号，无法登记到访' }

  const observe = (input.观察人员 ?? '').trim()
  if (!observe) return { ok: false, message: '缺少必填字段：观察人员' }
  const at = (input.到访时刻 ?? '').trim() || nowText()

  const visitRows = listRows('visit')
  const existing = visitRows.find(
    (row) =>
      String(row['操作编号'] ?? '') === operationCode &&
      String(row.status) !== '已撤回',
  )
  if (existing && String(existing.status) === '已确认') {
    return {
      ok: true,
      message: `同一操作已有确认回执：${existing['登记编号']}（${existing['实际点位']} ${existing['点位编号']}），未重复登记`,
      visitCode: String(existing['登记编号']),
      code: String(existing['登记编号']),
    }
  }

  let routeRef = (input.关联路线 ?? '').trim()
  let routeRow: EntryRow | null = null
  if (routeRef) {
    routeRow = findRoute(listRows('route'), routeRef)
    if (!routeRow) {
      return { ok: false, message: `没有找到登记编号为 ${routeRef} 的步行路线` }
    }
    routeRef = String(routeRow['登记编号'] ?? routeRef)
  }
  // 归属没核定时，路线关联这一项不能选；即使绕过页面提交，这里也会拦住。
  if (!ownership.code) {
    return { ok: false, message: '归属未核定，不能关联到步行路线' }
  }

  const note = noteForOperation(operationCode)
  const id = existing ? Number(existing.id) : nextEntryId(visitRows)
  const base = entryValues('visit', {
    到访时刻: at,
    观察人员: observe,
    点位名称: ownership.name,
    实际点位: ownership.name,
    点位编号: ownership.code,
    定位依据: ownership.basis,
    来源定位记录: String(location['登记编号'] ?? ''),
    操作编号: operationCode,
    来源笔记: note ? String(note['登记编号']) : String(location['关联笔记'] ?? ''),
    关联路线: routeRef,
    负责人: input.负责人 ?? String(location['负责人'] ?? ''),
    登记编号: String(existing?.['登记编号'] ?? codeOf('visit', id, 'VISI')),
  })
  const visit: EntryRow = {
    id,
    ...base,
    status: '已确认',
    pending: false,
    abnormal: false,
  }
  saveEntry('visit', visit)
  saveEntry('location', {
    ...location,
    '归属点位': ownership.name,
    '归属点位编号': ownership.code,
    '关联到访': String(visit['登记编号']),
    '关联笔记': note ? String(note['登记编号']) : String(location['关联笔记'] ?? ''),
    status: '已确认',
    pending: false,
  })
  if (note) syncNoteVisit(operationCode, String(visit['登记编号']))
  if (routeRow) {
    // 起点只写一次：路线已经由别的确认到访定下起点时，后补的到访不能把起点改走。
    const linkedCode = String(routeRow['来源到访'] ?? '')
    const previouslyLinked = linkedCode
      ? listRows('visit').find(
          (item) => String(item['登记编号'] ?? '') === linkedCode &&
            String(item['操作编号'] ?? '') !== operationCode,
        )
      : null
    if (!previouslyLinked) saveEntry('route', routeStartFromVisit(routeRow, visit))
  }
  // 北坡的到访核定后，所有把它列为出发候选的出发安排都用同一次安排继续推进。
  refreshAllDepartures()
  return {
    ok: true,
    message: `已登记到访：${ownership.name}（${ownership.code}），回执 ${visit['登记编号']}`,
    visitCode: String(visit['登记编号']),
    code: String(visit['登记编号']),
  }
}

export function findOperationTrail(operationCode: string): {
  notes: EntryRow[]
  locations: EntryRow[]
  visits: EntryRow[]
  operationCode: string
} {
  const code = operationCode.trim()
  return {
    notes: listRows('note').filter((row) => String(row['关联操作编号'] ?? '') === code),
    locations: listRows('location').filter((row) => String(row['操作编号'] ?? '') === code),
    visits: listRows('visit').filter((row) => String(row['操作编号'] ?? '') === code),
    operationCode: code,
  }
}

export type Trail = ReturnType<typeof findOperationTrail> & { resolvedFrom: string }

/** 用操作编号、笔记编号、定位登记编号或到访回执号都能找回同一笔操作的去向。 */
export function lookupTrail(input: string): Trail | null {
  const code = input.trim()
  if (!code) return null
  const notes = listRows('note')
  const locations = listRows('location')
  const visits = listRows('visit')
  let operationCode = code
  if (/^NOTE-/i.test(code)) {
    const note = notes.find((row) => String(row['登记编号'] ?? '').toUpperCase() === code.toUpperCase())
    if (note) operationCode = String(note['关联操作编号'] ?? '')
  } else if (/^LOCA-/i.test(code)) {
    const location = locations.find((row) => String(row['登记编号'] ?? '').toUpperCase() === code.toUpperCase())
    if (location) operationCode = String(location['操作编号'] ?? '')
  } else if (/^VISI-/i.test(code)) {
    const visit = visits.find((row) => String(row['登记编号'] ?? '').toUpperCase() === code.toUpperCase())
    if (visit) operationCode = String(visit['操作编号'] ?? '')
  }
  const trail = findOperationTrail(operationCode)
  if (!trail.notes.length && !trail.locations.length && !trail.visits.length) return null
  return { ...trail, resolvedFrom: code }
}

/* ------------------------------ 出发安排 ------------------------------ */

function routeCandidateCodes(routeRow: EntryRow | null): string[] {
  if (!routeRow) return []
  const text = [routeRow['出发候选点位'], routeRow['起始点位编号']]
    .map((value) => String(value ?? ''))
    .join('；')
  const codes = text.match(/SITE-[\w-]+/gi) || []
  return [...new Set(codes.map((code) => code.toUpperCase()))]
}

function visitsAtCodes(visitRows: EntryRow[], codes: string[]): EntryRow[] {
  const confirmed = visitRows.filter((row) => String(row.status) === '已确认')
  const byCode = new Map<string, EntryRow>()
  for (const row of confirmed) {
    const code = String(row['点位编号'] ?? '').toUpperCase()
    if (!codes.includes(code)) continue
    // 同一点位多次到访只取最早的一条作为出发依据，避免同一次安排反复累加。
    if (!byCode.has(code)) byCode.set(code, row)
  }
  return [...byCode.values()]
}

function conflictLines(row: EntryRow): string[] {
  return String(row['冲突说明'] ?? '')
    .split(/；|;/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function unresolvedConflicts(lines: string[], visits: EntryRow[]): string[] {
  const handled = visits.map((row) => String(row['点位编号'] ?? '').toUpperCase())
  return lines.filter((line) => {
    const codes = (line.match(/SITE-[\w-]+/gi) || []).map((code) => code.toUpperCase())
    // 带点位编号的冲突行，在对应点位已有确认到访后就解除。
    if (codes.length) return codes.some((code) => !handled.includes(code))
    // 没有编号的冲突行无法判定归属，保持等待，避免同名点位误放行。
    return true
  })
}

function refreshedDeparture(row: EntryRow): EntryRow {
  const routeRows = listRows('route')
  const visitRows = listRows('visit')
  const route = findRoute(routeRows, String(row['关联路线'] ?? '') || String(row['路线编号'] ?? ''))
  const codes = routeCandidateCodes(route)
  const visits = visitsAtCodes(visitRows, codes)
  const basis = [...new Set(visits.map((visit) => `${visit['实际点位']}（${visit['点位编号']}）已确认到访 ${visit['登记编号']}`))]
    .join('；')
  const conflicts = unresolvedConflicts(conflictLines(row), visits)
  const state = String(row['出发状态'] ?? '等待')
  const issued = state === '已发出' || state === '已取消'
  // 有任一候选点位的确认到访就满足出发；未核定的另一处冲突只保留提示，不挡已满足的安排。
  const nextState = issued ? state : visits.length ? '可领取' : '等待'
  return {
    ...row,
    '满足依据': basis || String(row['满足依据'] ?? ''),
    '冲突说明': conflicts.join('；'),
    // 已发出的集合点是实际发放凭据，后补依据不得改写；未发出的保留原登记集合点。
    '集合点': String(row['集合点'] ?? ''),
    '集合点编号': String(row['集合点编号'] ?? ''),
    '关联到访': issued ? String(row['关联到访'] ?? '') : visits[0] ? String(visits[0]['登记编号']) : '',
    '出发状态': nextState,
    pending: nextState === '等待' || nextState === '可领取',
  }
}

function refreshAllDepartures(): EntryRow[] {
  const rows = listRows('departure').map(refreshedDeparture)
  saveRows('departure', rows)
  return rows
}

export function recheckDeparture(id: number): FieldResult {
  const row = rowOf('departure', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的出发安排` }
  const refreshed = refreshedDeparture(row)
  saveEntry('departure', refreshed)
  const view = departureView(refreshed)
  if (view.state === '已发出') {
    return {
      ok: true,
      message: `这趟已发出，实际集合点：${view.meetingName}（${view.meetingCode}）`,
      state: view.state,
    }
  }
  if (view.state === '可领取') {
    return {
      ok: true,
      message: `这趟已有可领的出发记录（${refreshed['登记编号']}），满足依据：${refreshed['满足依据']}`,
      state: view.state,
    }
  }
  const reason = view.conflicts.join('；') || '还没有满足出发的到访'
  return {
    ok: true,
    message: `这趟仍在等待：${reason}；核对完成后可从同一次安排继续出发`,
    state: view.state,
  }
}

/** 路线页：核对这条路线是否已有可领（或已发出）的出发记录。 */
export function checkRouteDepartures(routeRef: string): FieldResult {
  const route = findRoute(listRows('route'), routeRef)
  if (!route) return { ok: false, message: `没有找到登记编号为 ${routeRef} 的步行路线` }
  const refs = routeRefsOf(route)
  const matched = listRows('departure').filter((row) =>
    refs.includes(String(row['关联路线'] ?? '')) || refs.includes(String(row['路线编号'] ?? '')),
  )
  if (!matched.length) {
    return { ok: true, message: '这趟还没有出发安排', items: [] }
  }
  const rows = refreshAllDepartures()
  const ours = rows.filter((row) =>
    refs.includes(String(row['关联路线'] ?? '')) || refs.includes(String(row['路线编号'] ?? '')),
  )
  const issued = ours.filter((row) => String(row['出发状态']) === '已发出')
  if (issued.length) {
    const points = issued
      .map((row) => `${row['集合点']}（${row['集合点编号']}）`)
      .join('；')
    return {
      ok: true,
      message: `这趟已发出 ${issued.length} 条出发记录，实际集合点：${points}`,
      items: ours,
      state: '已发出',
    }
  }
  const claimable = ours.filter((row) => String(row['出发状态']) === '可领取')
  if (claimable.length) {
    return {
      ok: true,
      message: `这趟有可领的出发记录（${claimable.map((row) => row['登记编号']).join('、')}）`,
      items: ours,
      state: '可领取',
    }
  }
  const waiting = ours.map((row) => {
    const reason = row['冲突说明'] || '还没有满足出发的到访'
    const basis = String(row['满足依据'] ?? '').trim()
    return basis
      ? `等待原因：${reason}；已有满足依据：${basis}`
      : `等待原因：${reason}`
  })
  return {
    ok: true,
    message: `${waiting.join('；')}；核对完成后可从同一次安排继续出发`,
    items: ours,
    state: '等待',
  }
}

/** 领取/发出：把实际集合点快照到记录里，之后不再改写。 */
export function issueDeparture(
  id: number,
  input: { 集合点?: string; 集合点编号?: string; 发放时刻?: string },
): FieldResult {
  const row = rowOf('departure', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的出发安排` }
  const current = refreshedDeparture(row)
  saveEntry('departure', current)
  if (String(current['出发状态']) === '已发出') {
    return {
      ok: true,
      message: `这趟已发出，实际集合点：${current['集合点']}（${current['集合点编号']}）`,
      state: '已发出',
      code: String(current['集合点编号']),
    }
  }
  if (String(current['出发状态']) !== '可领取') {
    const reason = conflictLines(current).join('；') || '还没有满足出发的到访'
    return { ok: false, message: `这趟仍在等待：${reason}；核对完成后可从同一次安排继续出发` }
  }
  const requestedCode = (input.集合点编号 ?? '').trim().toUpperCase()
  const requestedName = (input.集合点 ?? '').trim()
  const sites = listRows('site')
  const site =
    (requestedCode && sites.find((item) => siteCodeOf(item).toUpperCase() === requestedCode)) ||
    (requestedName && sites.find((item) => siteNameOf(item) === requestedName)) ||
    null
  if ((requestedCode || requestedName) && !site) {
    return { ok: false, message: '没有找到这个集合点对应的观察点位' }
  }
  if (site && !String(site.status).includes('已确认')) {
    return { ok: false, message: '集合点必须是已确认的观察点位' }
  }
  // 默认集合点：已登记的集合点 → 满足出发的那笔到访的实际点位 → 路线候选。
  // 不能直接取第一个候选，否则东段会被改写成北坡。
  const route = findRoute(listRows('route'), String(current['关联路线'] ?? ''))
  const candidates = routeCandidateCodes(route)
  const visitCode = String(current['关联到访'] ?? '')
  const basisVisit = listRows('visit').find(
    (visit) => String(visit['登记编号'] ?? '') === visitCode && String(visit.status) === '已确认',
  )
  const defaultCode =
    String(current['集合点编号'] ?? '').toUpperCase() ||
    String(basisVisit?.['点位编号'] ?? '').toUpperCase() ||
    candidates[0] ||
    String(route?.['起始点位编号'] ?? '').toUpperCase()
  const finalSite =
    site ||
    sites.find((item) => siteCodeOf(item).toUpperCase() === defaultCode) ||
    sites.find(
      (item) =>
        basisVisit &&
        siteNameOf(item) === String(basisVisit['实际点位'] ?? '') &&
        String(item.status).includes('已确认'),
    ) ||
    null
  if (!finalSite) {
    return { ok: false, message: '还没有可用的实际集合点，请先在路线或点位中核定' }
  }
  const issued: EntryRow = {
    ...current,
    '集合点': siteNameOf(finalSite),
    '集合点编号': siteCodeOf(finalSite),
    '出发状态': '已发出',
    '发放时刻': (input.发放时刻 ?? '').trim() || nowText(),
    '关联到访': String(current['关联到访'] ?? ''),
    pending: false,
  }
  saveEntry('departure', issued)
  // 后补的北坡到访只会补足满足依据，集合点保持发放时的实际点位。
  refreshAllDepartures()
  return {
    ok: true,
    message: `出发记录已发出（${issued['登记编号']}），实际集合点：${issued['集合点']}（${issued['集合点编号']}）`,
    state: '已发出',
    code: String(issued['登记编号']),
  }
}

export function cancelDeparture(id: number): FieldResult {
  const row = rowOf('departure', id)
  if (!row) return { ok: false, message: `没有找到编号为 ${id} 的出发安排` }
  const updated: EntryRow = { ...row, '出发状态': '已取消', pending: false }
  saveEntry('departure', updated)
  return { ok: true, message: `已取消出发安排 ${row['登记编号']}` }
}

export function departureRows(): EntryRow[] {
  return listRows('departure')
}

export function routeCandidates(routeRow: EntryRow): string[] {
  return routeCandidateCodes(routeRow)
}

export function confirmedVisitForRoute(routeRef: string): EntryRow | null {
  return findVisitForRoute(findRoute(listRows('route'), routeRef), listRows('visit'))
}
