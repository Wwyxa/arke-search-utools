export type FilterKey = 'file' | 'folder' | 'type' | 'ext' | 'size' | 'dm'

export interface QueryToken {
  text: string
  start: number
  end: number
}

export interface FilterToken extends QueryToken {
  key: FilterKey
  value: string
}

export interface FilterEdit {
  query: string
  error: string | null
}

export function tokenizeQuery(query: string): QueryToken[] {
  const tokens: QueryToken[] = []
  let start = -1
  let quoted = false
  for (let index = 0; index < query.length; index += 1) {
    const character = query[index]!
    if (character === '\\' && quoted) {
      index += 1
      continue
    }
    if (character === '"') {
      quoted = !quoted
      if (start < 0) start = index
      continue
    }
    if (!quoted && /\s/.test(character)) {
      if (start >= 0) tokens.push({ text: query.slice(start, index), start, end: index })
      start = -1
      continue
    }
    if (start < 0) start = index
  }
  if (start >= 0) tokens.push({ text: query.slice(start), start, end: query.length })
  return tokens
}

export function parseFilters(query: string): FilterToken[] {
  const filters: FilterToken[] = []
  for (const token of tokenizeQuery(query)) {
    const match = /^(file|folder|type|ext|size|dm):(.*)$/i.exec(token.text)
    if (match?.[1] && match[2] !== undefined) {
      filters.push({ ...token, key: match[1].toLowerCase() as FilterKey, value: match[2] })
    } else if (/^\*\.[^\s*]+$/i.test(token.text)) {
      filters.push({ ...token, key: 'ext', value: token.text.slice(2) })
    }
  }
  return filters
}

function replaceRange(query: string, start: number, end: number, value: string): string {
  return `${query.slice(0, start)}${value}${query.slice(end)}`
}

export function clearCategory(query: string): FilterEdit {
  let next = query
  for (const key of ['file', 'folder', 'type'] as FilterKey[]) {
    const edit = editFilter(next, key, null)
    if (edit.error) return edit
    next = edit.query
  }
  return { query: next, error: null }
}

export function editFilter(query: string, key: FilterKey, value: string | null): FilterEdit {
  const matches = parseFilters(query).filter((token) => token.key === key)
  if (matches.length > 1) {
    return { query, error: `存在多个 ${key}: 条件，请在输入框中手动修改` }
  }
  if (matches.length === 1) {
    const token = matches[0]!
    if (value === null) {
      let start = token.start
      let end = token.end
      while (query[end] !== undefined && /\s/.test(query[end]!)) end += 1
      if (end === query.length) {
        while (start > 0 && /\s/.test(query[start - 1]!)) start -= 1
      }
      return { query: replaceRange(query, start, end, ''), error: null }
    }
    return { query: replaceRange(query, token.start, token.end, `${key}:${value}`), error: null }
  }
  if (value === null) return { query, error: null }
  const prefix = query.trim().length === 0 ? '' : `${query.trimEnd()} `
  return { query: `${prefix}${key}:${value}`, error: null }
}
