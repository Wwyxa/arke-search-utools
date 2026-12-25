import { describe, expect, it } from 'vitest'
import {
  decodeJson,
  parseSearchResponse,
  parseStateResponse,
  parseStateWindowsResponse,
} from '../bridge/arke/protocol'
import { hasContentFilter, validateQuery } from '../shared/query'
describe('Arke protocol', () => {
  it('maps hits and preserves unknown sizes as null', () => {
    const result = parseSearchResponse({
      v: 1,
      hits: [
        { path: 'D:\\资料\\报告.pdf', is_dir: false, size: 0 },
        { path: 'D:\\资料\\目录', is_dir: true, size: null },
        {
          path: 'C:\\large.bin',
          is_dir: false,
          size: Number.MAX_SAFE_INTEGER + 1,
        },
      ],
      more: false,
      total: 3,
      extension: true,
    })

    expect(result).toEqual({
      status: 'ok',
      data: {
        hits: [
          { path: 'D:\\资料\\报告.pdf', isDir: false, size: 0 },
          { path: 'D:\\资料\\目录', isDir: true, size: null },
          { path: 'C:\\large.bin', isDir: false, size: null },
        ],
        more: false,
        total: 3,
        legacyStats: false,
      },
    })
  })

  it('distinguishes missing, null and zero totals and rejects malformed stats', () => {
    expect(parseSearchResponse({ v: 1, hits: [], more: false, total: null }).status).toBe('ok')
    expect(parseSearchResponse({ v: 1, hits: [], more: false }).status).toBe('ok')
    const legacy = parseSearchResponse({ v: 1, hits: [{ path: 'D:\\a', is_dir: false, size: 0 }] })
    expect(legacy.status === 'ok' ? legacy.data : null).toEqual({
      hits: [{ path: 'D:\\a', isDir: false, size: 0 }],
      more: false,
      total: null,
      legacyStats: true,
    })
    expect(parseSearchResponse({ v: 1, hits: [], more: false, total: null }).status).toBe('ok')
    const zero = parseSearchResponse({ v: 1, hits: [], more: false, total: 0 })
    expect(zero.status === 'ok' ? zero.data : null).toEqual({
      hits: [],
      more: false,
      total: 0,
      legacyStats: false,
    })
    expect(
      parseSearchResponse({ v: 1, hits: [{ path: 'D:\\a', is_dir: false, size: 0 }], more: false }),
    ).toEqual({
      status: 'ok',
      data: {
        hits: [{ path: 'D:\\a', isDir: false, size: 0 }],
        more: false,
        total: null,
        legacyStats: false,
      },
    })
    expect(
      parseSearchResponse({
        v: 1,
        hits: [{ path: 'D:\\a', is_dir: false, size: 0 }],
        more: false,
        total: 0,
      }),
    ).toEqual({ status: 'error', code: 'protocol' })
    expect(
      parseSearchResponse({ v: 1, hits: [{ path: 'D:\\a', is_dir: false, size: 0 }], more: 'yes' }),
    ).toEqual({ status: 'error', code: 'protocol' })
  })

  it('maps a missing folder to directory_missing', () => {
    expect(parseSearchResponse({ v: 1, error: { code: 'not_found', message: 'x' } })).toEqual({
      status: 'error',
      code: 'directory_missing',
    })
  })

  it('rejects malformed success responses', () => {
    expect(
      parseSearchResponse({
        v: 1,
        hits: [{ path: 'relative.txt', is_dir: false, size: 1 }],
        more: false,
        total: null,
      }),
    ).toEqual({
      status: 'error',
      code: 'protocol',
    })
    expect(
      parseSearchResponse({
        v: 1,
        hits: [],
        error: { code: 'unavailable', message: 'x' },
      }),
    ).toEqual({
      status: 'error',
      code: 'protocol',
    })
    expect(parseSearchResponse({ v: 2, hits: [] })).toEqual({
      status: 'error',
      code: 'protocol',
    })
  })

  it('maps stable upstream error codes', () => {
    expect(
      parseSearchResponse({
        v: 1,
        error: { code: 'bad_request', message: 'x' },
      }),
    ).toEqual({
      status: 'error',
      code: 'invalid_query',
    })
    expect(
      parseSearchResponse({
        v: 1,
        error: { code: 'unsupported_version', message: 'x' },
      }),
    ).toEqual({
      status: 'error',
      code: 'incompatible',
    })
    expect(
      parseSearchResponse({
        v: 1,
        error: { code: 'unavailable', message: 'x' },
      }),
    ).toEqual({
      status: 'error',
      code: 'unavailable',
    })
    expect(parseSearchResponse({ v: 1, error: { code: 'new_error', message: 'x' } })).toEqual({
      status: 'error',
      code: 'protocol',
    })
  })

  it('strictly decodes UTF-8 and rejects malformed JSON', () => {
    const bytes = Buffer.from(JSON.stringify({ v: 1, hits: [] }))
    expect(decodeJson(bytes)).toEqual({
      status: 'ok',
      data: { v: 1, hits: [] },
    })
    expect(decodeJson(Buffer.from([0xff]))).toEqual({
      status: 'error',
      code: 'protocol',
    })
    expect(decodeJson(Buffer.from('{'))).toEqual({
      status: 'error',
      code: 'protocol',
    })
  })

  it('reads folders from every Arke window, tab, and pane', () => {
    expect(
      parseStateResponse({
        v: 1,
        windows: [
          {
            hwnd: '0x1',
            active: true,
            tabs: [
              {
                active: true,
                panes: [
                  {
                    active: true,
                    location: { kind: 'folder', path: 'D:\\Work' },
                    selection: ['D:\\Work\\report.docx'],
                  },
                  { active: false, location: { kind: 'home' }, selection: [] },
                ],
              },
              {
                active: false,
                panes: [
                  { active: true, location: { kind: 'folder', path: 'E:\\Backup' } },
                  { active: false, location: { kind: 'folder', path: 'D:\\Work' } },
                ],
              },
            ],
          },
          {
            hwnd: '0x2',
            active: false,
            tabs: [
              {
                active: true,
                panes: [
                  { active: true, location: { kind: 'remote', url: 'sftp://example.test' } },
                  { active: false, location: { kind: 'folder', path: '\\\\server\\share' } },
                ],
              },
            ],
          },
        ],
      }),
    ).toEqual({
      status: 'ok',
      data: {
        folders: [
          { path: 'D:\\Work', active: true },
          { path: 'E:\\Backup', active: false },
          { path: '\\\\server\\share', active: false },
        ],
      },
    })
  })

  it('resolves the active folder pane of a matched Arke window', () => {
    const result = parseStateWindowsResponse({
      v: 1,
      windows: [
        {
          hwnd: '0x1',
          active: true,
          tabs: [
            {
              active: true,
              panes: [
                { active: true, location: { kind: 'folder', path: 'D:\\Work' } },
                { active: false, location: { kind: 'home' } },
              ],
            },
          ],
        },
      ],
    })

    expect(result).toEqual({
      status: 'ok',
      data: {
        windows: [
          {
            hwnd: '0x1',
            active: true,
            tabs: [
              {
                active: true,
                panes: [
                  { active: true, location: { kind: 'folder', path: 'D:\\Work' } },
                  { active: false, location: { kind: 'home' } },
                ],
              },
            ],
          },
        ],
      },
    })
  })

  it('rejects malformed state responses and maps unavailable errors', () => {
    expect(
      parseStateResponse({ v: 1, windows: [{ hwnd: '0x1', active: true, tabs: {} }] }),
    ).toEqual({
      status: 'error',
      code: 'protocol',
    })
    expect(
      parseStateResponse({ v: 1, error: { code: 'unavailable', message: 'not running' } }),
    ).toEqual({ status: 'error', code: 'unavailable' })
  })
})

describe('query validation', () => {
  it('detects content filters only outside quoted text', () => {
    expect(hasContentFilter('content:demo')).toBe(true)
    expect(hasContentFilter('报告 CONTENT:"demo value" ext:pdf')).toBe(true)
    expect(hasContentFilter('"notes content:demo" ext:pdf')).toBe(false)
    expect(hasContentFilter('notes\\"content:demo')).toBe(false)
    expect(validateQuery('   ')).toBe('invalid_query')
    expect(validateQuery('content:demo')).toBe('content_unsupported')
  })
})
