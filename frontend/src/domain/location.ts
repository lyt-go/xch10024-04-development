import type { EntryRow } from '@/data/types'
import { parseFix } from './field-ops'

export const MODULE = 'location'
export const ENTITY = '定位记录'
export const NAME = '定位记录'
export const OPERATION_TERM = "确认位置"
export const FIELDS = ["定位时刻", "经纬坐标", "定位精度", "归属状态", "归属点位", "归属点位编号", "定位依据", "候选点位", "核对说明", "操作编号", "关联笔记", "关联到访", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["定位时刻", "经纬坐标", "定位精度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"归属核对": "待确认", "重新打开核定": "待确认", "登记到访": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const fix = missing.length ? null : parseFix({ ...values, id: 0, status: '', pending: false, abnormal: false })
  if (missing.length === 0 && !fix) {
    missing.push("经纬坐标或定位精度")
  }
  return missing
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
