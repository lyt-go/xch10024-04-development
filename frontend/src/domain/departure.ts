import type { EntryRow } from '@/data/types'
import { departureView } from './field-ops'

export const MODULE = 'departure'
export const ENTITY = '出发安排'
export const NAME = '出发记录'
export const OPERATION_TERM = "发出出发记录"
export const FIELDS = ["出发安排", "关联路线", "路线编号", "集合点", "集合点编号", "出发状态", "满足依据", "关联到访", "发放时刻", "冲突说明", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["出发安排", "关联路线", "集合点", "集合点编号"]
export const STATUS_ORDER = ["等待", "可领取", "已发出", "已取消"]
export const ACTION_RULES: Record<string, string> = {"核对出发安排": "可领取", "发出出发记录": "已发出", "领取出发记录": "已发出", "取消出发": "已取消"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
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
    abnormal: rows.filter((row) => departureView(row).hasConflict).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row['出发状态'] === status).length]),
    ),
  }
}
