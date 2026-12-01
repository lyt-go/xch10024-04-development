/** 一次现场操作的操作编号；笔记、定位和到访都挂到同一个编号上。 */
const KEY = 'field-notebook:active-operation'

export function activeOperation(): string {
  if (typeof window === 'undefined' || !window.localStorage) return ''
  return window.localStorage.getItem(KEY) ?? ''
}

export function setActiveOperation(code: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  if (code.trim()) window.localStorage.setItem(KEY, code.trim())
  else window.localStorage.removeItem(KEY)
}
