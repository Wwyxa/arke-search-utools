import { describe, expect, it } from 'vitest'
import { createHighlighter } from '../src/results/highlight'

function marked(query: string, name: string) {
  return createHighlighter(query)
    .name(name)
    .map((part) => (part.match ? `[${part.text}]` : part.text))
    .join('')
}

function markedFolder(query: string, path: string) {
  return createHighlighter(query)
    .folder(path)
    .map((part) => (part.match ? `[${part.text}]` : part.text))
    .join('')
}

describe('result highlights', () => {
  it('matches name and folder terms separately from the original text', () => {
    expect(marked('docs\\report', 'report-docs.txt')).toBe('[report]-docs.txt')
    expect(markedFolder('docs/report', 'D:\\report\\docs')).toBe('D:\\report\\[docs]')
    expect(marked('report', 'İReport.txt')).toBe('İ[Report].txt')
    expect(marked('foo.', 'foo-foo.txt')).toBe('foo-[foo.]txt')
    expect(marked('content:foo*bar', 'bar.txt')).toBe('bar.txt')
  })

  it('marks only the literal characters matched by a whole-name pattern', () => {
    expect(marked('foo*', 'Foo-foo.txt')).toBe('[Foo]-foo.txt')
    expect(marked('a?b.*', 'aab.bak')).toBe('[a]a[b].bak')
    expect(marked('a?b.*', 'a📂b.txt')).toBe('[a]📂[b].txt')
    expect(marked('a*b*c', 'ababc')).toBe('[ab]ab[c]')
    expect(marked('*.pdf', 'Report.pdf')).toBe('Report.pdf')
  })
})
