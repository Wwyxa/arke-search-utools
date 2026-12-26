import { highlightTerms } from '../search/filters'

interface TextSegment {
  text: string
  match: boolean
}

function escapeLiteral(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 按 * 拆成固定长度的片段，依次查找，避免多个 .* 组合时反复回溯。
function compileGlob(pattern: string) {
  return pattern.split(/\*+/).flatMap((part, index, parts) => {
    if (!part) return []
    const start = index === 0 ? '^' : ''
    const end = index === parts.length - 1 ? '$' : ''
    // 末尾的 .* 仍要求文件名有点号，但扩展名分隔符不着色。
    const extension = index === parts.length - 2 && parts[index + 1] === '' && part.endsWith('.')
    const body = (extension ? part.slice(0, -1) : part)
      .split('?')
      .map((literal) => (literal ? `(${escapeLiteral(literal)})` : ''))
      .join('.')
    return new RegExp(start + body + (extension ? '\\.' : '') + end, 'dgiu')
  })
}

function markGlob(text: string, parts: RegExp[], marks: Uint8Array) {
  let offset = 0
  const ranges: [number, number][] = []
  for (const part of parts) {
    part.lastIndex = offset
    const match = part.exec(text)
    if (!match) return
    offset = part.lastIndex
    // 第 0 组为整个片段，其余组只包含字面文本。
    for (const range of match.indices!.slice(1)) {
      if (range) ranges.push(range)
    }
  }
  for (const [start, end] of ranges) marks.fill(1, start, end)
}

export function createHighlighter(query: string) {
  const { names, folders, globs } = highlightTerms(query)
  return { name: highlighter(names, globs), folder: highlighter(folders) }
}

function highlighter(words: string[], globs: string[] = []) {
  const literals = words.map((word) => new RegExp(escapeLiteral(word), 'giu'))
  const patterns = globs.map(compileGlob)
  return (text: string): TextSegment[] => {
    if (!text) return []
    if (!literals.length && !patterns.length) return [{ text, match: false }]
    const marks = new Uint8Array(text.length)
    for (const literal of literals) {
      for (const match of text.matchAll(literal)) {
        marks.fill(1, match.index, match.index + match[0].length)
      }
    }
    for (const pattern of patterns) markGlob(text, pattern, marks)
    return segmentsOf(text, marks)
  }
}

function segmentsOf(text: string, marks: Uint8Array): TextSegment[] {
  const segments: TextSegment[] = []
  let start = 0
  for (let index = 1; index < text.length; index += 1) {
    if (marks[index] === marks[index - 1]) continue
    segments.push({ text: text.slice(start, index), match: marks[start] === 1 })
    start = index
  }
  segments.push({ text: text.slice(start), match: marks[start] === 1 })
  return segments
}
