import { ref } from 'vue'
import type { SavedFilter } from './filters'

const STORAGE_KEY = 'savedFilters'

function isSavedFilter(value: unknown): value is SavedFilter {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.text === 'string' &&
    (record.scope === 'computer' || record.scope === 'folder') &&
    (record.path === null || typeof record.path === 'string')
  )
}

function parseSavedFilters(value: unknown): SavedFilter[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const filters: SavedFilter[] = []
  for (const item of value) {
    if (!isSavedFilter(item)) continue
    if (seen.has(item.id)) continue
    if (item.scope === 'folder' && !item.path) continue
    seen.add(item.id)
    filters.push({
      id: item.id,
      name: item.name,
      text: item.text,
      scope: item.scope,
      path: item.path,
    })
  }
  return filters
}

export function loadSavedFilters(): SavedFilter[] {
  try {
    return parseSavedFilters(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return []
  }
}

function persist(filters: SavedFilter[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters))
  } catch {
    // 存储不可用时仅影响本次会话内的保存，不中断搜索界面
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `filter-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function sameQuery(
  left: SavedFilter,
  right: { text: string; scope: 'computer' | 'folder'; path: string | null },
): boolean {
  return left.text === right.text && left.scope === right.scope && left.path === right.path
}

export interface SavedQuery {
  text: string
  scope: 'computer' | 'folder'
  path: string | null
}

export function useSavedFilters() {
  const filters = ref<SavedFilter[]>(loadSavedFilters())

  function save(name: string, query: SavedQuery): SavedFilter {
    const existing = filters.value.find((filter) => sameQuery(filter, query))
    if (existing) {
      existing.name = name
      persist(filters.value)
      return existing
    }
    const filter: SavedFilter = { id: createId(), name, ...query }
    filters.value = [...filters.value, filter]
    persist(filters.value)
    return filter
  }

  function update(id: string, query: SavedQuery) {
    const filter = filters.value.find((item) => item.id === id)
    if (!filter) return
    filter.text = query.text
    filter.scope = query.scope
    filter.path = query.path
    persist(filters.value)
  }

  function rename(id: string, name: string) {
    const filter = filters.value.find((item) => item.id === id)
    if (!filter || !name.trim()) return
    filter.name = name.trim()
    persist(filters.value)
  }

  function remove(id: string) {
    filters.value = filters.value.filter((item) => item.id !== id)
    persist(filters.value)
  }

  return { filters, save, update, rename, remove }
}
