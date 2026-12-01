import type { EntryRow } from '@/data/types'

export const MODULE = 'route'
export const ENTITY = '步行路线'
export const NAME = '步行路线'
export const OPERATION_TERM = "确认路线"
export const FIELDS = ["起始点位", "终止点位", "路段长度", "起始点位编号", "终止点位编号", "来源到访", "出发候选点位", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["起始点位", "终止点位", "路段长度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认路线": "已确认", "核对出发安排": "待确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  // 起点必须写清点位编号，否则「北坡」这类同名点位会被带到别的坡。
  if (values["起始点位"]?.trim() && !values["起始点位编号"]?.trim()) {
    missing.push("起始点位编号")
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
