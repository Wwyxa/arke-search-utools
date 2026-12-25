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

export function validateQuery(query: string): ArkeErrorCode | null {
  if (query.trim().length === 0) return 'invalid_query'
  if (hasContentFilter(query)) return 'content_unsupported'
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

const ABSOLUTE_FOLDER_PATH = /^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+)/i

export function isAbsoluteFolderPath(path: string): boolean {
  return ABSOLUTE_FOLDER_PATH.test(path)
}

export function normalizeFolderPath(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/\//g, '\\')
}

export function isWithinFolder(path: string, folder: string): boolean {
  const normalizedPath = path.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  const normalizedFolder = folder.replace(/\//g, '\\').replace(/[\\/]+$/, '')
  if (normalizedPath === normalizedFolder) return true
  return normalizedPath.startsWith(`${normalizedFolder}\\`)
}
