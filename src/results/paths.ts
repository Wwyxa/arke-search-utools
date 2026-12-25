export function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

export function parentPath(path: string): string {
  const parts = path.split(/[\\/]/)
  parts.pop()
  const joined = parts.join('\\')
  if (/^[a-z]:$/i.test(joined)) return `${joined}\\`
  if (/^\\\\[^\\]+\\?$/.test(joined)) return joined
  if (/^\\\\[^\\]+\\[^\\]+\\?$/.test(joined)) return joined
  return joined || path
}

export function fileManagerPath(target: { path: string; isDir: boolean }): string {
  return target.isDir ? target.path : parentPath(target.path)
}

export function formatSize(size: number | null): string {
  if (size === null) return ''
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}
