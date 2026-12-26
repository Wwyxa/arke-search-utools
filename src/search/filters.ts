export type FilterKey = 'file' | 'folder' | 'type' | 'ext' | 'size' | 'dm' | 'datemodified'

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

export type { SavedFilter } from '../../shared/preferences'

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

const TYPE_GROUPS = [
  ['folder', 'folders', 'dir'],
  ['document', 'documents', 'doc', 'docs'],
  ['image', 'images', 'picture', 'pictures', 'pic', 'photo'],
  ['audio', 'music', 'sound'],
  ['video', 'videos', 'movie'],
  ['archive', 'archives', 'zip', 'compressed'],
  ['code', 'source'],
  ['app', 'apps', 'exe', 'program', 'executable'],
]

export function canonicalType(value: string) {
  const type = value.toLowerCase()
  return TYPE_GROUPS.find((group) => group.includes(type))?.[0]
}

export function isCategory({ key, value }: FilterToken): boolean {
  if (key === 'file' || key === 'folder') return value === ''
  if (key !== 'type') return false
  const types = value.split(/[;,]/).filter(Boolean)
  return types.length > 0 && types.every(canonicalType)
}

function parseFilter(token: QueryToken): FilterToken | undefined {
  const match = /^(file|folder|type|ext|size|dm|datemodified):(.*)$/i.exec(token.text)
  if (match?.[1] && match[2] !== undefined) {
    const rawKey = match[1].toLowerCase()
    const key: FilterKey = rawKey === 'datemodified' ? 'dm' : (rawKey as FilterKey)
    return { ...token, key, value: match[2] }
  }
  if (/^\*\.[a-z0-9][a-z0-9+#-]*$/i.test(token.text)) {
    return { ...token, key: 'ext', value: token.text.slice(2) }
  }
}

export function parseFilters(query: string): FilterToken[] {
  return tokenizeQuery(query)
    .map(parseFilter)
    .filter((token) => token !== undefined)
}

export function highlightTerms(query: string) {
  const names: string[] = []
  const folders: string[] = []
  const globs: string[] = []
  for (const token of tokenizeQuery(query)) {
    const { text } = token
    if (parseFilter(token) || /^content:/i.test(text)) continue
    if (/[?*]/.test(text) && !/[:"\\/]/.test(text)) {
      if (text !== '*.*' && /[^?*]/.test(text)) globs.push(text)
      continue
    }
    const word = text.replace(/^'/, '').replaceAll('"', '').replaceAll('/', '\\')
    const split = word.lastIndexOf('\\')
    // Arke 以最后一个路径分隔符为界，之前的普通词也属于目录条件。
    if (split >= 0) {
      folders.push(...names)
      names.length = 0
      if (split > 0) folders.push(word.slice(0, split))
    }
    const name = word.slice(split + 1)
    if (name) names.push(name)
  }
  return { names, folders, globs }
}

function replaceRange(query: string, start: number, end: number, value: string): string {
  return `${query.slice(0, start)}${value}${query.slice(end)}`
}

export function clearCategory(query: string): FilterEdit {
  const filters = parseFilters(query)
  let next = query
  for (const key of ['file', 'folder', 'type'] as const) {
    const matches = filters.filter((token) => token.key === key)
    if (!matches.length) continue
    if (matches.some((token) => !isCategory(token))) {
      return { query, error: `无法识别 ${key}: 条件，请在输入框中手动修改` }
    }
    const edit = editFilter(next, key, null)
    if (edit.error) return { query, error: edit.error }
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
