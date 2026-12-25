import { ref } from 'vue'

const RENAME_KEY = 'categoryRenames'
const HIDDEN_KEY = 'hiddenCategories'

function parseRenames(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const renames: Record<string, string> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof val === 'string' && val.trim()) renames[key] = val.trim()
  }
  return renames
}

function parseHidden(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function loadCategoryCustomization(): {
  renames: Record<string, string>
  hidden: string[]
} {
  try {
    const raw = JSON.parse(localStorage.getItem(RENAME_KEY) ?? 'null')
    return {
      renames: parseRenames(raw),
      hidden: parseHidden(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? 'null')),
    }
  } catch {
    return { renames: {}, hidden: [] }
  }
}

export function useCategoryCustomization() {
  const renames = ref<Record<string, string>>(loadCategoryCustomization().renames)
  const hidden = ref<string[]>(loadCategoryCustomization().hidden)

  function rename(original: string, name: string) {
    const trimmed = name.trim()
    if (!trimmed) return
    renames.value = { ...renames.value, [original]: trimmed }
    persist()
  }

  function restoreName(original: string) {
    const next = { ...renames.value }
    delete next[original]
    renames.value = next
    persist()
  }

  function hide(original: string) {
    if (hidden.value.includes(original)) return
    hidden.value = [...hidden.value, original]
    persist()
  }

  function show(original: string) {
    hidden.value = hidden.value.filter((item) => item !== original)
    persist()
  }

  function displayName(original: string): string {
    return renames.value[original] ?? original
  }

  function persist() {
    try {
      localStorage.setItem(RENAME_KEY, JSON.stringify(renames.value))
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden.value))
    } catch {
      // 存储不可用时仅影响本次会话
    }
  }

  return { renames, hidden, rename, restoreName, hide, show, displayName }
}
