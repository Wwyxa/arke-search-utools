import type { SearchKind, SearchScope } from './contracts'
import { isAbsoluteFolderPath, normalizeFolderPath, parseHandwrittenScope } from './query'

export interface SavedQuery {
  text: string
  scope: SearchScope
  path: string | null
  kind: SearchKind | null
}

export interface SavedFilter extends SavedQuery {
  id: string
  name: string
}

export interface Preferences {
  theme: 'system' | 'light' | 'dark'
  previewOpen: boolean
  sidebarWidth: number | null
  savedFilters: SavedFilter[]
  categoryRenames: Record<string, string>
  hiddenCategories: string[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parsePreferences(value: unknown): Preferences {
  const data = record(value) ? value : {}
  const savedFilters: SavedFilter[] = []
  const seen = new Set<string>()
  for (const item of Array.isArray(data.savedFilters) ? data.savedFilters : []) {
    if (!record(item)) continue
    const { id, name, text, scope, path, kind } = item
    if (
      typeof id !== 'string' ||
      !id ||
      seen.has(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      typeof text !== 'string'
    )
      continue
    if (scope !== 'computer' && scope !== 'folder') continue
    const folder = scope === 'folder' && typeof path === 'string' ? normalizeFolderPath(path) : null
    if (scope === 'folder' && (!folder || !isAbsoluteFolderPath(folder))) continue
    if (kind != null && kind !== 'file' && kind !== 'folder') continue
    seen.add(id)
    let query = text
    if (folder && kind === undefined) {
      const parsed = parseHandwrittenScope(text)
      if (parsed?.path === folder) query = parsed.query
      if (query === '*') query = ''
    }
    savedFilters.push({ id, name, text: query, scope, path: folder, kind: kind ?? null })
  }
  const categoryRenames: Record<string, string> = {}
  if (record(data.categoryRenames)) {
    for (const [key, name] of Object.entries(data.categoryRenames)) {
      if (typeof name === 'string' && name.trim()) categoryRenames[key] = name.trim()
    }
  }
  return {
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : 'system',
    previewOpen: data.previewOpen === true,
    sidebarWidth:
      typeof data.sidebarWidth === 'number' && Number.isFinite(data.sidebarWidth)
        ? data.sidebarWidth
        : null,
    savedFilters,
    categoryRenames,
    hiddenCategories: Array.isArray(data.hiddenCategories)
      ? data.hiddenCategories.filter((name): name is string => typeof name === 'string' && !!name)
      : [],
  }
}
