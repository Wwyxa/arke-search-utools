import { TextDecoder } from 'node:util'
import type {
  ArkeErrorCode,
  Hit,
  OpenedFoldersData,
  SearchData,
  ServiceResult,
  WindowPaneSnapshot,
  WindowSnapshot,
  WindowTabSnapshot,
} from '../../shared/contracts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFullPath(value: string): boolean {
  return /^[a-z]:\\/i.test(value) || /^\\\\[^\\]+\\[^\\]+/i.test(value)
}

function parseHit(value: unknown): Hit | null {
  if (!isRecord(value)) return null
  if (typeof value.path !== 'string' || !isFullPath(value.path)) return null
  if (typeof value.is_dir !== 'boolean') return null
  if (
    value.size !== null &&
    (typeof value.size !== 'number' || !Number.isInteger(value.size) || value.size < 0)
  ) {
    return null
  }

  return {
    path: value.path,
    isDir: value.is_dir,
    size: typeof value.size === 'number' && Number.isSafeInteger(value.size) ? value.size : null,
  }
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function mapErrorCode(code: string): ArkeErrorCode {
  switch (code) {
    case 'bad_request':
      return 'invalid_query'
    case 'unknown_command':
    case 'unsupported_version':
      return 'incompatible'
    case 'unavailable':
      return 'unavailable'
    case 'not_found':
      return 'directory_missing'
    default:
      return 'protocol'
  }
}

export function decodeJson(bytes: Uint8Array): ServiceResult<unknown> {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { status: 'ok', data: JSON.parse(text) as unknown }
  } catch {
    return { status: 'error', code: 'protocol' }
  }
}

export function parseSearchResponse(value: unknown): ServiceResult<SearchData> {
  if (!isRecord(value) || value.v !== 1) return { status: 'error', code: 'protocol' }

  const hasHits = Object.hasOwn(value, 'hits')
  const hasError = Object.hasOwn(value, 'error')
  if (hasHits === hasError) return { status: 'error', code: 'protocol' }

  if (hasError) return parseError(value.error)

  if (!Array.isArray(value.hits)) return { status: 'error', code: 'protocol' }
  const hits: Hit[] = []
  for (const item of value.hits) {
    const hit = parseHit(item)
    if (!hit) return { status: 'error', code: 'protocol' }
    hits.push(hit)
  }

  const hasMore = Object.hasOwn(value, 'more')
  const hasTotal = Object.hasOwn(value, 'total')
  let more = false
  if (hasMore) {
    if (typeof value.more !== 'boolean') {
      return { status: 'error', code: 'protocol' }
    }
    more = value.more
  }
  let total: number | null = null
  let legacyStats = false
  if (hasTotal) {
    const rawTotal = value.total
    if (rawTotal === null) {
      total = null
    } else if (isNonNegativeSafeInteger(rawTotal)) {
      total = rawTotal
      if (total < hits.length) return { status: 'error', code: 'protocol' }
    } else {
      return { status: 'error', code: 'protocol' }
    }
  }
  if (!hasMore && !hasTotal) legacyStats = true
  return { status: 'ok', data: { hits, more, total, legacyStats } }
}

export function parseStateResponse(value: unknown): ServiceResult<OpenedFoldersData> {
  if (!isRecord(value) || value.v !== 1) return { status: 'error', code: 'protocol' }

  const hasWindows = Object.hasOwn(value, 'windows')
  const hasError = Object.hasOwn(value, 'error')
  if (hasWindows === hasError) return { status: 'error', code: 'protocol' }
  if (hasError) return parseError(value.error)
  if (!Array.isArray(value.windows)) return { status: 'error', code: 'protocol' }

  const folders = new Map<string, { path: string; active: boolean }>()
  for (const window of value.windows) {
    if (
      !isRecord(window) ||
      typeof window.hwnd !== 'string' ||
      typeof window.active !== 'boolean' ||
      !Array.isArray(window.tabs)
    ) {
      return { status: 'error', code: 'protocol' }
    }
    for (const tab of window.tabs) {
      if (!isRecord(tab) || typeof tab.active !== 'boolean' || !Array.isArray(tab.panes)) {
        return { status: 'error', code: 'protocol' }
      }
      for (const pane of tab.panes) {
        if (!isRecord(pane) || typeof pane.active !== 'boolean' || !isRecord(pane.location)) {
          return { status: 'error', code: 'protocol' }
        }
        const location = pane.location
        if (location.kind !== 'folder') continue
        if (typeof location.path !== 'string' || !isFullPath(location.path)) {
          return { status: 'error', code: 'protocol' }
        }
        const key = location.path.toLowerCase()
        const active = window.active && tab.active && pane.active
        const existing = folders.get(key)
        if (existing) existing.active ||= active
        else folders.set(key, { path: location.path, active })
      }
    }
  }

  return { status: 'ok', data: { folders: [...folders.values()] } }
}

function parseError(value: unknown): ServiceResult<never> {
  if (!isRecord(value)) return { status: 'error', code: 'protocol' }
  if (typeof value.code !== 'string' || typeof value.message !== 'string') {
    return { status: 'error', code: 'protocol' }
  }
  const code = mapErrorCode(value.code)
  if (code === 'protocol' && !['not_allowed', 'not_found'].includes(value.code)) {
    return { status: 'error', code: 'protocol' }
  }
  return { status: 'error', code }
}

export function parseStateWindowsResponse(
  value: unknown,
): ServiceResult<{ windows: WindowSnapshot[] }> {
  if (!isRecord(value) || value.v !== 1) return { status: 'error', code: 'protocol' }

  const hasWindows = Object.hasOwn(value, 'windows')
  const hasError = Object.hasOwn(value, 'error')
  if (hasWindows === hasError) return { status: 'error', code: 'protocol' }
  if (hasError) return parseError(value.error)
  if (!Array.isArray(value.windows)) return { status: 'error', code: 'protocol' }

  const windows: WindowSnapshot[] = []
  for (const window of value.windows) {
    if (
      !isRecord(window) ||
      typeof window.hwnd !== 'string' ||
      typeof window.active !== 'boolean' ||
      !Array.isArray(window.tabs)
    ) {
      return { status: 'error', code: 'protocol' }
    }
    const tabs: WindowTabSnapshot[] = []
    for (const tab of window.tabs) {
      if (!isRecord(tab) || typeof tab.active !== 'boolean' || !Array.isArray(tab.panes)) {
        return { status: 'error', code: 'protocol' }
      }
      const panes: WindowPaneSnapshot[] = []
      for (const pane of tab.panes) {
        if (!isRecord(pane) || typeof pane.active !== 'boolean' || !isRecord(pane.location)) {
          return { status: 'error', code: 'protocol' }
        }
        const location = pane.location
        panes.push({
          active: pane.active,
          location: {
            kind: typeof location.kind === 'string' ? location.kind : '',
            ...(typeof location.path === 'string' ? { path: location.path } : {}),
          },
        })
      }
      tabs.push({ active: tab.active, panes })
    }
    windows.push({ hwnd: window.hwnd, active: window.active, tabs })
  }

  return { status: 'ok', data: { windows } }
}
