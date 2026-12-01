import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  cancelDeparture,
  checkOwnership,
  checkRouteDepartures,
  createLocation,
  issueDeparture,
  registerVisit,
  recheckDeparture,
  reopenOperation,
} from './field-ops-service'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  // 定位与到访不能绕过归属核对：统一交给现场到访服务处理。
  if (key === 'location') {
    return createLocation({
      定位时刻: values['定位时刻'] ?? '',
      经纬坐标: values['经纬坐标'] ?? '',
      定位精度: values['定位精度'] ?? '',
      操作编号: values['操作编号'] ?? '',
      负责人: values['负责人'] ?? '',
    })
  }
  if (key === 'visit') {
    const source = (values['来源定位记录'] ?? '').trim()
    if (!source) {
      return { ok: false, message: '到访登记只能从已核定归属的定位记录发起，请先核对点位归属' }
    }
    const location = listRows('location').find((row) => String(row['登记编号'] ?? '') === source)
    if (!location) {
      return { ok: false, message: `没有找到登记编号为 ${source} 的定位记录` }
    }
    return registerVisit(Number(location.id), {
      观察人员: values['观察人员'] ?? '',
      到访时刻: values['到访时刻'] ?? '',
      关联路线: values['关联路线'] ?? '',
      负责人: values['负责人'] ?? '',
    })
  }
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

export function runAction(
  key: string,
  id: number,
  action: string,
  values: Record<string, string> = {},
): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  if (key === 'route' && action === '核对出发安排') {
    return checkRouteDepartures(values['关联路线'] ?? '')
  }
  if (key === 'location') {
    if (action === '归属核对') return checkOwnership(id)
    if (action === '重新打开核定') return reopenOperation(id)
    if (action === '登记到访') {
      return registerVisit(id, {
        观察人员: values['观察人员'] ?? '',
        关联路线: values['关联路线'] ?? '',
        负责人: values['负责人'] ?? '',
      })
    }
  }
  if (key === 'visit' && action === '登记到访') {
    return { ok: false, message: '到访登记只能从已核定归属的定位记录发起' }
  }
  if (key === 'departure') {
    if (action === '核对出发安排') return recheckDeparture(id)
    if (action === '领取出发记录' || action === '发出出发记录') {
      return issueDeparture(id, {
        集合点编号: values['集合点编号'] ?? '',
        集合点: values['集合点'] ?? '',
        发放时刻: values['发放时刻'] ?? '',
      })
    }
    if (action === '取消出发') return cancelDeparture(id)
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const fields = meta.displayFields ?? meta.fields
  const header = ['id', ...fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
