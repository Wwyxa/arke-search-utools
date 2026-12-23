export const defaultSidebarWidth = 176
export const minSidebarWidth = 56
export const maxSidebarWidth = 320
export const sidebarCollapseWidth = 104

export function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return defaultSidebarWidth
  return Math.round(Math.max(minSidebarWidth, Math.min(maxSidebarWidth, value)))
}

export function snapSidebarWidth(value: number): number {
  const width = clampSidebarWidth(value)
  return width < sidebarCollapseWidth ? minSidebarWidth : width
}

export function restoreSidebarWidth(value: number): number {
  if (!Number.isFinite(value) || value < sidebarCollapseWidth) return defaultSidebarWidth
  return clampSidebarWidth(value)
}
