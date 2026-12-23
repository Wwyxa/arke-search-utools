import type { ArkeErrorCode } from './contracts'

export interface SearchRequest {
  v: 1
  cmd: 'search'
  query: string
  limit: number
  scope: 'computer'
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

export function createSearchRequest(query: string, limit = SEARCH_PAGE_SIZE): SearchRequest {
  return { v: 1, cmd: 'search', query, limit, scope: 'computer' }
}

export function createStateRequest(): StateRequest {
  return { v: 1, cmd: 'state', selection: false }
}
