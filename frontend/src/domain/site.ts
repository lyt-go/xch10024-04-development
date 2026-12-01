import type { EntryRow } from '@/data/types'
import { siteLat, siteLon, siteRadius } from './field-ops'

export const MODULE = 'site'
export const ENTITY = '观察点位'
export const NAME = '观察点位'
export const OPERATION_TERM = "确认点位"
export const FIELDS = ["点位名称", "区域名称", "路径编号", "纬度", "经度", "业务范围半径", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["点位名称", "区域名称", "路径编号"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认点位": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  for (const field of ["纬度", "经度"]) {
    if (!values[field]?.trim()) continue
    if (!Number.isFinite(Number(values[field]))) missing.push(field)
  }
  if (values["业务范围半径"]?.trim() && !(Number(values["业务范围半径"]) > 0)) {
    missing.push("业务范围半径")
  }
  return missing
}

/** 归属核对只认有中心点与业务范围半径的已确认点位。 */
export function unusableForCoverage(row: EntryRow): string[] {
  const problems: string[] = []
  if (siteLat(row) === null) problems.push('纬度')
  if (siteLon(row) === null) problems.push('经度')
  if (siteRadius(row) === null) problems.push('业务范围半径')
  return problems
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
