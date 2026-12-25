import { describe, expect, it } from 'vitest'
import {
  createSearchRequest,
  isNetworkPath,
  isWithinFolder,
  parseHandwrittenScope,
} from '../shared/query'

describe('search request construction', () => {
  it('keeps the whole-computer scope without a path', () => {
    expect(createSearchRequest('报告', 50)).toEqual({
      v: 1,
      cmd: 'search',
      query: '报告',
      limit: 50,
      scope: 'computer',
    })
  })

  it('carries an explicit folder scope and kind', () => {
    expect(
      createSearchRequest('报告 ext:pdf', {
        scope: 'folder',
        path: 'D:\\Downloads',
        kind: 'file',
        limit: 50,
      }),
    ).toEqual({
      v: 1,
      cmd: 'search',
      query: '报告 ext:pdf',
      limit: 50,
      scope: 'folder',
      path: 'D:\\Downloads',
      kind: 'file',
    })
  })

  it('checks folder membership by path segment', () => {
    expect(isWithinFolder('D:\\Work\\report.pdf', 'D:\\Work')).toBe(true)
    expect(isWithinFolder('D:\\Work2\\report.pdf', 'D:\\Work')).toBe(false)
    expect(isWithinFolder('\\\\server\\share\\a.txt', '\\\\server\\share')).toBe(true)
    expect(isWithinFolder('\\\\server\\share2\\a.txt', '\\\\server\\share')).toBe(false)
  })

  it('parses unquoted handwritten folder prefixes', () => {
    expect(parseHandwrittenScope('D:\\Work\\ 报告')).toMatchObject({
      scope: 'folder',
      path: 'D:\\Work',
      query: '报告',
    })
    expect(parseHandwrittenScope('\\\\server\\share\\sub 关键词')).toMatchObject({
      scope: 'folder',
      path: '\\\\server\\share\\sub',
      query: '关键词',
    })
    expect(parseHandwrittenScope('docs\\report')).toBeNull()
    expect(parseHandwrittenScope('D:\\Work\\report')).toMatchObject({
      scope: 'folder',
      path: 'D:\\Work\\report',
      query: '',
    })
  })

  it('treats a drive root as a whole-drive scope', () => {
    expect(parseHandwrittenScope('D:')).toMatchObject({
      scope: 'folder',
      path: 'D:\\',
      query: '',
    })
    expect(parseHandwrittenScope('D:\\')).toMatchObject({
      scope: 'folder',
      path: 'D:\\',
      query: '',
    })
  })

  it('parses quoted handwritten folder prefixes', () => {
    expect(parseHandwrittenScope('"D:\\My Projects" ext:ts')).toMatchObject({
      scope: 'folder',
      path: 'D:\\My Projects',
      query: 'ext:ts',
    })
    expect(parseHandwrittenScope('"\\\\server\\share\\中文 目录" 报告')).toMatchObject({
      scope: 'folder',
      path: '\\\\server\\share\\中文 目录',
      query: '报告',
    })
    expect(parseHandwrittenScope('"relative\\path" 报告')).toBeNull()
  })

  it('detects network paths that skip the local existence check', () => {
    expect(isNetworkPath('\\\\server\\share\\sub')).toBe(true)
    expect(isNetworkPath('D:\\Work')).toBe(false)
  })
})
