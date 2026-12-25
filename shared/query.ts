import type { ArkeErrorCode, SearchKind, SearchScope } from './contracts'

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

const DRIVE_ROOT = /^[a-z]:$/i
const DRIVE_PATH = /^[a-z]:(?:\\|\/)[^\s]*/i
const UNC_PATH = /^(?:\\\\|\/\/)[^\s]*/i

/**
 * 手写范围统一语法（输入以明确绝对路径开头）：
 *  - 带引号：`"D:\My Projects" ext:ts`，路径取引号内文本，空格后为关键词。
 *  - 根盘符：`D:` 或 `D:\` 表示整盘范围。
 *  - 路径 + 空格 + 关键词：`D:\Work 报告`——关键词必须在空格之后。
 *    不带空格紧跟的内容视为路径的一部分，例如 `D:\Work\sub` 是进入子目录范围，
 *    与窗口入口「列出目录内容」语义一致。
 * 其余文本保持为 Arke 的关键词/目录名辅助查询（如 `docs\report`）。
 */
export function parseHandwrittenScope(text: string): HandwrittenScope | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  if (trimmed.startsWith('"')) {
    const closing = trimmed.indexOf('"', 1)
    if (closing < 0) return null
    const candidate = trimmed.slice(1, closing)
    if (!isAbsoluteFolderPath(candidate)) return null
    const query = trimmed.slice(closing + 1).trim()
    return { scope: 'folder', path: normalizeFolderPath(candidate), query }
  }

  if (DRIVE_ROOT.test(trimmed)) {
    return { scope: 'folder', path: normalizeFolderPath(trimmed), query: '' }
  }

  const driveMatch = DRIVE_PATH.exec(trimmed)
  const uncMatch = UNC_PATH.exec(trimmed)
  const pathMatch = driveMatch?.[0] ?? uncMatch?.[0]
  if (!pathMatch) return null
  return {
    scope: 'folder',
    path: normalizeFolderPath(pathMatch),
    query: trimmed.slice(pathMatch.length).trim(),
  }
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

/**
 * 输入框文本去除已确定目录的前缀，得到查询关键词。
 * 例如 `D:\Work\ 报告` 在范围 `D:\Work` 时返回 `报告`；仅路径时返回 `*`。
 * 文本不以该目录开头时原样返回（如窗口入口的纯关键词）。
 */
export function queryWithoutFolderPrefix(text: string, folder: string | null): string {
  if (!folder) return text
  const normalizedFolder = folder.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  const normalized = text.replace(/\//g, '\\')
  const prefix = `${normalizedFolder}\\`
  if (!normalized.toLowerCase().startsWith(prefix.toLowerCase())) return text
  const remainder = normalized.slice(prefix.length).trim()
  return remainder || '*'
}

export function isWithinFolder(path: string, folder: string): boolean {
  const normalizedPath = path.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  const normalizedFolder = folder.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  if (normalizedPath === normalizedFolder) return true
  return normalizedPath.startsWith(`${normalizedFolder}\\`)
}
