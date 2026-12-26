import { describe, expect, it } from 'vitest'
import { clearCategory, editFilter, parseFilters, tokenizeQuery } from '../src/search/filters'

describe('query filters', () => {
  it('ignores filter-looking text inside quotes', () => {
    const query = '"notes content:demo" ext:pdf'
    expect(tokenizeQuery(query)).toHaveLength(2)
    expect(parseFilters(query).map((filter) => filter.key)).toEqual(['ext'])
  })

  it('replaces only the selected condition and preserves unknown input', () => {
    expect(editFilter('"季度 报告" unknown ext:pdf dm:7d', 'ext', 'docx').query).toBe(
      '"季度 报告" unknown ext:docx dm:7d',
    )
    expect(editFilter('"季度 报告" ext:pdf dm:7d', 'dm', null).query).toBe('"季度 报告" ext:pdf')
  })

  it('adds a filter to an empty query and recognizes wildcard extensions', () => {
    expect(editFilter('', 'size', '>10mb').query).toBe('size:>10mb')
    expect(parseFilters('*.PDF').map((filter) => [filter.key, filter.value])).toEqual([
      ['ext', 'PDF'],
    ])
  })

  it('keeps files and folders in the default all category', () => {
    expect(clearCategory('报告').query).toBe('报告')
    expect(parseFilters(clearCategory('报告').query)).toEqual([])
  })

  it('clears the category without removing advanced filters', () => {
    expect(clearCategory('报告 type:image ext:png size:>1mb').query).toBe('报告 ext:png size:>1mb')
  })

  it('refuses to guess when duplicate conditions cannot be safely edited', () => {
    expect(editFilter('ext:pdf ext:docx', 'ext', 'txt')).toEqual({
      query: 'ext:pdf ext:docx',
      error: '存在多个 ext: 条件，请在输入框中手动修改',
    })
  })

  it('recognizes datemodified and leaves wildcard and multi-dot extensions alone', () => {
    expect(parseFilters('报告 datemodified:today ext:pdf').map((filter) => filter.key)).toEqual([
      'dm',
      'ext',
    ])
    expect(parseFilters('*.tar.gz').map((filter) => filter.key)).toEqual([])
    expect(parseFilters('*.p?g').map((filter) => filter.key)).toEqual([])
    expect(parseFilters('*.pdf').map((filter) => [filter.key, filter.value])).toEqual([
      ['ext', 'pdf'],
    ])
  })

  it('does not strip category conditions with unknown values', () => {
    expect(clearCategory('报告 file:demo type:unknown').query).toBe('报告 file:demo type:unknown')
    expect(clearCategory('报告 file: type:image').query).toBe('报告')
    expect(clearCategory('报告 type:EXE;docs').query).toBe('报告')
    expect(clearCategory('报告 file: type:app;unknown').query).toBe('报告 file: type:app;unknown')
  })
})
