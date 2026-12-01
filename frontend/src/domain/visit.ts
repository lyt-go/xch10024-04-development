import type { EntryRow } from '@/data/types'

export const MODULE = 'visit'
export const ENTITY = '到访记录'
export const NAME = '到访记录'
export const OPERATION_TERM = "登记到访"
export const FIELDS = ["到访时刻", "观察人员", "点位名称", "实际点位", "点位编号", "定位依据", "来源定位记录", "操作编号", "来源笔记", "关联路线", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["到访时刻", "观察人员", "实际点位"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  // 到访必须以核定过的实际点位落账：只填名称、没有点位编号的，不算有效到访。
  if (values["实际点位"]?.trim() && !values["点位编号"]?.trim()) {
    missing.push("点位编号")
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
