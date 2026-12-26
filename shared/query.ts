import type { ArkeErrorCode, Hit, SearchKind, SearchScope } from './contracts'

export interface SearchRequest {
  v: 1
  cmd: 'search'
  query: string
  limit: number
  scope: SearchScope
  path?: string
  kind?: SearchKind
}

export interface StateRequest {
  v: 1
  cmd: 'state'
  selection: false
}

export const SEARCH_PAGE_SIZE = 50
export const SEARCH_MAX_LIMIT = 1000

// 扩容会重新查询，结果可能重排或缺项。列表和预览必须使用相同的下标。
export function appendHits(current: Hit[], incoming: Hit[]): Hit[] {
  const merged = [...current]
  const seen = new Set(current.map((hit) => hit.path))
  for (const hit of incoming) {
    if (merged.length >= SEARCH_MAX_LIMIT) break
    if (seen.has(hit.path)) continue
    seen.add(hit.path)
    merged.push(hit)
  }
  return merged
}

export function hasContentFilter(query: string): boolean {
  let inQuotes = false
  let atTokenStart = true
  let tokenHasQuotes = false

  for (let index = 0; index < query.length; index += 1) {
    const character = query[index]
    if (character === '\\' && query[index + 1] === '"') {
      tokenHasQuotes = true
      index += 1
      continue
    }
    if (character === '"') {
      inQuotes = !inQuotes
      tokenHasQuotes = true
      continue
    }
    if (!inQuotes && /\s/.test(character ?? '')) {
      atTokenStart = true
      tokenHasQuotes = false
      continue
    }
    if (!inQuotes && atTokenStart && !tokenHasQuotes) {
      if (query.slice(index, index + 8).toLowerCase() === 'content:') return true
    }
    atTokenStart = false
  }

  return false
}

export function validateQuery(query: string, allowContent = false): ArkeErrorCode | null {
  if (query.trim().length === 0) return 'invalid_query'
  // 正文搜索仅在与目录范围（Arke 0.15 search_below）一起使用时开放
  if (hasContentFilter(query) && !allowContent) return 'content_unsupported'
  return null
}

export function createSearchRequest(
  query: string,
  options: { scope?: SearchScope; path?: string; kind?: SearchKind; limit?: number } | number = {},
): SearchRequest {
  const opts = typeof options === 'number' ? { limit: options } : options
  const scope: SearchScope = opts.scope ?? 'computer'
  const request: SearchRequest = {
    v: 1,
    cmd: 'search',
    query,
    limit: opts.limit ?? SEARCH_PAGE_SIZE,
    scope,
  }
  if (scope === 'folder') {
    if (!opts.path) throw new Error('folder search requires a path')
    request.path = opts.path
  }
  if (opts.kind) request.kind = opts.kind
  return request
}

export function createStateRequest(): StateRequest {
  return { v: 1, cmd: 'state', selection: false }
}

export interface HandwrittenScope {
  scope: 'folder'
  path: string
  query: string
}

// 绝对路径尚未输入完整时暂停搜索，避免把半截路径发给全电脑搜索。
export function hasFolderPrefix(text: string): boolean {
  return /^"?(?:[a-z]:(?:[\\/]|\s|"|$)|\\\\|\/\/)/i.test(text.trimStart())
}

export function parseHandwrittenScope(text: string): HandwrittenScope | null {
  const trimmed = text.trim()
  if (!hasFolderPrefix(trimmed)) return null
  const match = /^(?:"([^"]+)"|(\S+))(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match) return null
  const path = normalizeFolderPath(match[1] ?? match[2]!)
  if (!isAbsoluteFolderPath(path)) return null
  return { scope: 'folder', path, query: match[3] ?? '' }
}

const ABSOLUTE_FOLDER_PATH = /^(?:[a-z]:(?:\\|\/)|\\\\[^\\]+\\[^\\]+)/i

export function isAbsoluteFolderPath(path: string): boolean {
  return ABSOLUTE_FOLDER_PATH.test(path)
}

/** UNC/网络共享路径：本地存在性检查可能走网络且很慢，交给 Arke 判定。 */
export function isNetworkPath(path: string): boolean {
  return /^(?:\\\\|\/\/)/.test(path)
}

export function normalizeFolderPath(path: string): string {
  const normalized = path.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  // 盘符根目录保留 `D:\`，避免变成不绝对的 `D:`
  if (/^[a-z]:$/i.test(normalized)) return `${normalized}\\`
  return normalized
}

export function isWithinFolder(path: string, folder: string): boolean {
  const normalizedPath = path.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  const normalizedFolder = folder.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  if (normalizedPath === normalizedFolder) return true
  return normalizedPath.startsWith(`${normalizedFolder}\\`)
}
