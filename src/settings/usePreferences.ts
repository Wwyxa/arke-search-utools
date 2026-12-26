import { ref, shallowRef } from 'vue'
import type { ArkeServices } from '../../shared/contracts'
import { parsePreferences, type Preferences } from '../../shared/preferences'

function legacyPreferences() {
  const data: Record<string, unknown> = {}
  for (const key of Object.keys(parsePreferences(null))) {
    try {
      const raw = localStorage.getItem(key)
      if (raw !== null) data[key] = key === 'theme' ? raw : JSON.parse(raw)
    } catch {
      // 单个旧值损坏时仍可迁移其他设置。
    }
  }
  return data
}

export function usePreferences(
  services: Pick<ArkeServices, 'loadPreferences' | 'savePreferences'>,
) {
  const loaded = services.loadPreferences()
  const error = ref(
    loaded.status === 'ok' ? '' : '无法读取本机偏好，已保留原文件，请检查数据目录后重新加载插件。',
  )
  const legacy = loaded.status === 'ok' && !loaded.data ? legacyPreferences() : {}
  const data = shallowRef(
    loaded.status === 'ok' && loaded.data ? loaded.data : parsePreferences(legacy),
  )

  function update(patch: Partial<Preferences>) {
    if (loaded.status !== 'ok') return false
    const next = { ...data.value, ...patch }
    if (services.savePreferences(next).status !== 'ok') {
      error.value = '本机偏好保存失败，请检查数据目录的写入权限和可用空间。'
      return false
    }
    data.value = next
    error.value = ''
    return true
  }

  if (Object.keys(legacy).length && update({})) {
    for (const key of Object.keys(legacy)) {
      if (
        key === 'savedFilters' &&
        (!Array.isArray(legacy[key]) || legacy[key].length !== data.value.savedFilters.length)
      )
        continue
      try {
        localStorage.removeItem(key)
      } catch {
        /* 后续启动只读取已落盘的偏好。 */
      }
    }
  }
  return { data, update, error }
}

export type PreferenceStore = ReturnType<typeof usePreferences>
