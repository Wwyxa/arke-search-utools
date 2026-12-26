import { computed } from 'vue'
import type { SavedFilter, SavedQuery } from '../../shared/preferences'
import type { PreferenceStore } from '../settings/usePreferences'

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `filter-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function useSavedFilters(store: PreferenceStore) {
  const filters = computed(() => store.data.value.savedFilters)

  function save(name: string, query: SavedQuery) {
    const existing = filters.value.find(
      (item) =>
        item.text === query.text &&
        item.path === query.path &&
        item.scope === query.scope &&
        item.kind === query.kind,
    )
    if (existing) return update(existing.id, { name })
    return store.update({ savedFilters: [...filters.value, { id: createId(), name, ...query }] })
  }

  function update(id: string, patch: SavedQuery | Pick<SavedFilter, 'name'>) {
    return store.update({
      savedFilters: filters.value.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })
  }

  function remove(id: string) {
    return store.update({ savedFilters: filters.value.filter((item) => item.id !== id) })
  }

  return { filters, save, update, remove }
}
