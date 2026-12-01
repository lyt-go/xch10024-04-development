import type { EntryRow } from '@/data/types'

export const MODULE = 'note'
export const ENTITY = '随手笔记'
export const NAME = '随手笔记'
export const OPERATION_TERM = "保存笔记"
export const FIELDS = ["记录地点", "观察主题", "记录人员", "笔记内容", "关联操作编号", "关联到访", "本机草稿", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["记录地点", "观察主题", "记录人员"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"保存笔记": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
