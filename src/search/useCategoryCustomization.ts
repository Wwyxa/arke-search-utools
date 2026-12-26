import { computed } from 'vue'
import type { PreferenceStore } from '../settings/usePreferences'

export function useCategoryCustomization(store: PreferenceStore) {
  const renames = computed(() => store.data.value.categoryRenames)
  const hidden = computed(() => store.data.value.hiddenCategories)

  function rename(original: string, name: string) {
    if (name.trim())
      store.update({ categoryRenames: { ...renames.value, [original]: name.trim() } })
  }

  function restoreName(original: string) {
    const next = { ...renames.value }
    delete next[original]
    store.update({ categoryRenames: next })
  }

  function hide(original: string) {
    if (!hidden.value.includes(original))
      store.update({ hiddenCategories: [...hidden.value, original] })
  }

  function show(original: string) {
    store.update({ hiddenCategories: hidden.value.filter((item) => item !== original) })
  }

  function displayName(original: string): string {
    return renames.value[original] ?? original
  }

  return { renames, hidden, rename, restoreName, hide, show, displayName }
}
