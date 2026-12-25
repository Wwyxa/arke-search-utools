import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ArkeServices, ServiceResult, SearchData } from '../shared/contracts'
import { useSearch } from '../src/search/useSearch'
import { SEARCH_MAX_LIMIT, SEARCH_PAGE_SIZE } from '../shared/query'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function services(): ArkeServices {
  return {
    getSettings: vi.fn(),
    discoverArke: vi.fn(),
    chooseArke: vi.fn(),
    checkConnection: vi.fn(),
    search: vi.fn<ArkeServices['search']>(),
    cancelSearch: vi.fn(),
    cancelCheck: vi.fn(),
    getOpenedFolders: vi.fn(),
    cancelOpenedFolders: vi.fn(),
    switchDialogDirectory: vi.fn(),
    resolveWindowDirectory: vi.fn(),
    chooseFolder: vi.fn(),
    pathExists: vi.fn(),
    preview: vi.fn<ArkeServices['preview']>(),
    cancelPreview: vi.fn(),
  }
}

function makeHits(count: number, offset = 0) {
  return Array.from({ length: count }, (_, index) => ({
    path: `D:\\file-${offset + index}.txt`,
    isDir: false,
    size: null,
  }))
}

async function settle() {
  await Promise.resolve()
  await Promise.resolve()
}

afterEach(() => vi.useRealTimers())

describe('useSearch', () => {
  it('debounces input and only submits the latest query', async () => {
    vi.useFakeTimers()
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: { hits: [], more: false, total: 0 },
    })
    const enabled = ref(true)
    const search = useSearch(api, enabled)
    search.setQuery('报')
    search.setQuery('报告')
    await vi.advanceTimersByTimeAsync(149)
    expect(api.search).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.search).toHaveBeenCalledTimes(1)
    expect(api.search).toHaveBeenCalledWith(1, '报告', {
      scope: 'computer',
      limit: SEARCH_PAGE_SIZE,
    })
    expect(search.phase.value).toBe('empty')
  })

  it('ignores an earlier response after the query changes', async () => {
    const api = services()
    const first = deferred<ServiceResult<SearchData>>()
    const second = deferred<ServiceResult<SearchData>>()
    vi.mocked(api.search).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const search = useSearch(api, ref(true))
    search.setQuery('old', true)
    search.setQuery('new', true)
    second.resolve({
      status: 'ok',
      data: {
        hits: [{ path: 'D:\\new.txt', isDir: false, size: 0 }],
        more: false,
        total: 1,
      },
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(search.selected.value?.path).toBe('D:\\new.txt')
    first.resolve({
      status: 'ok',
      data: {
        hits: [{ path: 'D:\\old.txt', isDir: false, size: null }],
        more: false,
        total: 1,
      },
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(search.selected.value?.path).toBe('D:\\new.txt')
  })

  it('ignores cancelled responses so the newest query owns the phase', async () => {
    const api = services()
    const cancelled = deferred<ServiceResult<SearchData>>()
    const fresh = deferred<ServiceResult<SearchData>>()
    vi.mocked(api.search).mockReturnValueOnce(cancelled.promise).mockReturnValueOnce(fresh.promise)
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    search.setQuery('pdf', true)
    expect(search.phase.value).toBe('loading')
    cancelled.resolve({ status: 'cancelled' })
    await settle()
    expect(search.phase.value).toBe('loading')
    expect(search.hits.value).toEqual([])
    fresh.resolve({
      status: 'ok',
      data: { hits: makeHits(1), more: false, total: 1 },
    })
    await settle()
    expect(search.phase.value).toBe('ready')
    expect(search.hits.value).toHaveLength(1)
  })

  it('blocks content queries without starting Arke', async () => {
    const api = services()
    const search = useSearch(api, ref(true))
    search.setQuery('报告 content:demo', true)
    await Promise.resolve()
    expect(api.search).not.toHaveBeenCalled()
    expect(search.error.value).toBe('content_unsupported')
  })

  it('allows content queries inside a confirmed folder scope', async () => {
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: { hits: [], more: false, total: null },
    })
    const search = useSearch(api, ref(true))
    search.setScope('folder', 'D:\\Work', null)
    search.setQuery('content:demo', true)
    await settle()
    expect(api.search).toHaveBeenCalledTimes(1)
    expect(api.search).toHaveBeenCalledWith(1, 'content:demo', {
      scope: 'folder',
      path: 'D:\\Work',
      limit: SEARCH_PAGE_SIZE,
    })
    expect(search.error.value).toBeNull()
  })

  it('keeps selection in range and clears results when cleared', async () => {
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: {
        hits: [
          { path: 'D:\\a.txt', isDir: false, size: null },
          { path: 'D:\\b.txt', isDir: false, size: 12 },
        ],
        more: false,
        total: 2,
      },
    })
    const search = useSearch(api, ref(true))
    search.setQuery('txt', true)
    await Promise.resolve()
    await Promise.resolve()
    search.move(1)
    expect(search.selected.value?.path).toBe('D:\\b.txt')
    expect(search.searchId.value).toBe(1)
    search.setQuery('', true)
    expect(search.hits.value).toEqual([])
    expect(search.searchId.value).toBeNull()
    expect(api.cancelSearch).toHaveBeenCalledWith(1)
    expect(search.phase.value).toBe('idle')
  })

  it('restores the folder listing when the query is cleared inside a folder scope', async () => {
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: { hits: makeHits(2), more: false, total: 2 },
    })
    const search = useSearch(api, ref(true))
    search.setScope('folder', 'D:\\Work', null)
    search.setQuery('txt', true)
    await settle()
    expect(search.phase.value).toBe('ready')
    search.setQuery('', true)
    expect(search.query.value).toBe('')
    expect(api.search).toHaveBeenLastCalledWith(2, '*', {
      scope: 'folder',
      path: 'D:\\Work',
      limit: SEARCH_PAGE_SIZE,
    })
    await settle()
    expect(search.phase.value).toBe('ready')
    expect(search.hits.value).toHaveLength(2)
  })

  it('loads more by increasing the limit and preserves the selected path', async () => {
    const api = services()
    vi.mocked(api.search)
      .mockResolvedValueOnce({
        status: 'ok',
        data: { hits: makeHits(SEARCH_PAGE_SIZE), more: true, total: 120 },
      })
      .mockResolvedValueOnce({
        status: 'ok',
        data: {
          hits: [{ path: 'D:\\new-first.txt', isDir: false, size: null }, ...makeHits(99)],
          more: true,
          total: 121,
        },
      })
      .mockResolvedValueOnce({
        status: 'ok',
        data: { hits: makeHits(120), more: false, total: 120 },
      })
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    search.select(7)
    await search.loadMore()

    expect(api.search).toHaveBeenNthCalledWith(2, 2, 'txt', { scope: 'computer', limit: 100 })
    expect(search.hits.value).toHaveLength(100)
    expect(search.hits.value[0]?.path).toBe('D:\\file-0.txt')
    expect(search.selected.value?.path).toBe('D:\\file-7.txt')
    expect(search.selectedIndex.value).toBe(7)
    expect(search.previewSelectedIndex.value).toBe(8)
    expect(search.hasMore.value).toBe(true)

    await search.loadMore()

    expect(api.search).toHaveBeenNthCalledWith(3, 3, 'txt', { scope: 'computer', limit: 200 })
    expect(search.hits.value).toHaveLength(121)
    expect(search.hasMore.value).toBe(false)
  })

  it('does not start concurrent load-more requests', async () => {
    const api = services()
    const pending = deferred<ServiceResult<SearchData>>()
    vi.mocked(api.search)
      .mockResolvedValueOnce({
        status: 'ok',
        data: { hits: makeHits(SEARCH_PAGE_SIZE), more: true, total: 120 },
      })
      .mockReturnValueOnce(pending.promise)
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    const loading = search.loadMore()
    await search.loadMore()

    expect(api.search).toHaveBeenCalledTimes(2)
    expect(search.loadingMore.value).toBe(true)

    pending.resolve({ status: 'ok', data: { hits: makeHits(100), more: true, total: 120 } })
    await loading
    expect(search.loadingMore.value).toBe(false)
  })

  it('keeps existing hits when loading more fails and allows retry', async () => {
    const api = services()
    vi.mocked(api.search)
      .mockResolvedValueOnce({
        status: 'ok',
        data: { hits: makeHits(SEARCH_PAGE_SIZE), more: true, total: 120 },
      })
      .mockResolvedValueOnce({ status: 'error', code: 'unavailable' })
      .mockResolvedValueOnce({
        status: 'ok',
        data: { hits: makeHits(75), more: false, total: 75 },
      })
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    await search.loadMore()

    expect(search.hits.value).toHaveLength(SEARCH_PAGE_SIZE)
    expect(search.phase.value).toBe('ready')
    expect(search.loadMoreError.value).toBe('unavailable')
    expect(search.searchId.value).toBe(1)

    await search.loadMore()

    expect(api.search).toHaveBeenNthCalledWith(3, 3, 'txt', { scope: 'computer', limit: 100 })
    expect(search.hits.value).toHaveLength(75)
    expect(search.loadMoreError.value).toBeNull()
    expect(search.hasMore.value).toBe(false)
  })

  it('stops at the Arke limit even when every response is full', async () => {
    const api = services()
    vi.mocked(api.search).mockImplementation(async (_requestId, _query, options) => ({
      status: 'ok',
      data: {
        hits: makeHits(options?.limit ?? SEARCH_PAGE_SIZE),
        more: (options?.limit ?? SEARCH_PAGE_SIZE) < SEARCH_MAX_LIMIT,
        total: (options?.limit ?? SEARCH_PAGE_SIZE) * 2,
      },
    }))
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    while (search.hasMore.value) await search.loadMore()

    expect(api.search).toHaveBeenLastCalledWith(6, 'txt', {
      scope: 'computer',
      limit: SEARCH_MAX_LIMIT,
    })
    expect(search.hits.value).toHaveLength(SEARCH_MAX_LIMIT)
    expect(search.hasMore.value).toBe(false)
  })

  it('caps appended results when new responses contain disjoint paths', async () => {
    const api = services()
    let offset = 0
    vi.mocked(api.search).mockImplementation(async (_requestId, _query, options) => {
      const limit = options?.limit ?? SEARCH_PAGE_SIZE
      const hits = makeHits(limit, offset)
      offset += limit
      return {
        status: 'ok',
        data: { hits, more: limit < SEARCH_MAX_LIMIT, total: limit * 2 },
      }
    })
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    while (search.hasMore.value) await search.loadMore()

    expect(search.hits.value).toHaveLength(SEARCH_MAX_LIMIT)
    expect(new Set(search.hits.value.map((hit) => hit.path)).size).toBe(SEARCH_MAX_LIMIT)
    expect(search.hasMore.value).toBe(false)
  })

  it('reuses the result when the same query is submitted again', async () => {
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: { hits: makeHits(1), more: false, total: 1 },
    })
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    search.setQuery('txt', true)
    await settle()
    search.retry()

    expect(api.search).toHaveBeenCalledTimes(1)
    expect(search.hits.value).toHaveLength(1)
    expect(search.phase.value).toBe('ready')
  })

  it('re-queries when the folder scope changes', async () => {
    const api = services()
    vi.mocked(api.search).mockResolvedValue({
      status: 'ok',
      data: { hits: makeHits(1), more: false, total: 1 },
    })
    const search = useSearch(api, ref(true))

    search.setQuery('txt', true)
    await settle()
    search.setScope('folder', 'D:\\Work', null)
    search.setQuery('txt', true)
    await settle()

    expect(api.search).toHaveBeenCalledTimes(2)
    expect(api.search).toHaveBeenNthCalledWith(2, 2, 'txt', {
      scope: 'folder',
      path: 'D:\\Work',
      limit: SEARCH_PAGE_SIZE,
    })
  })
})
