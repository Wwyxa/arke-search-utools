import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { ArkeServices, Hit, PreviewData, ServiceResult } from '../shared/contracts'
import { usePreview } from '../src/preview/usePreview'

function services(): ArkeServices {
  return {
    loadPreferences: vi.fn(),
    savePreferences: vi.fn(),
    getSettings: vi.fn(),
    discoverArke: vi.fn(),
    chooseArke: vi.fn(),
    checkConnection: vi.fn(),
    search: vi.fn(),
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

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

const hits = ref<Hit[]>([
  { path: 'D:\\a.txt', isDir: false, size: 1 },
  { path: 'D:\\b.txt', isDir: false, size: 2 },
])

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('usePreview', () => {
  it('does not read content while the preview panel is disabled', async () => {
    vi.useFakeTimers()
    const api = services()
    const scope = effectScope()
    scope.run(() => usePreview(api, ref(false), hits, ref(0), ref(1)))
    await vi.advanceTimersByTimeAsync(120)
    expect(api.preview).not.toHaveBeenCalled()
    scope.stop()
  })

  it('debounces selection changes and only applies the latest response', async () => {
    vi.useFakeTimers()
    const api = services()
    const first = deferred<ServiceResult<PreviewData>>()
    const second = deferred<ServiceResult<PreviewData>>()
    vi.mocked(api.preview).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const enabled = ref(true)
    const selectedIndex = ref(0)
    const searchId = ref(1)
    const scope = effectScope()
    const rows = ref([hits.value[0]!])
    const preview = scope.run(() => usePreview(api, enabled, rows, selectedIndex, searchId))!

    await vi.advanceTimersByTimeAsync(119)
    expect(api.preview).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.preview).toHaveBeenCalledWith(1, 1, 0)
    rows.value = hits.value
    await vi.advanceTimersByTimeAsync(120)
    expect(api.cancelPreview).not.toHaveBeenCalled()

    selectedIndex.value = 1
    await vi.advanceTimersByTimeAsync(120)
    expect(api.preview).toHaveBeenCalledWith(2, 1, 1)
    second.resolve({
      status: 'ok',
      data: { kind: 'text', hit: hits.value[1]!, modifiedAt: null, text: 'B', truncated: false },
    })
    await Promise.resolve()
    first.resolve({
      status: 'ok',
      data: { kind: 'text', hit: hits.value[0]!, modifiedAt: null, text: 'A', truncated: false },
    })
    await Promise.resolve()
    expect(preview.data.value).toMatchObject({ kind: 'text', text: 'B' })
    scope.stop()
  })

  it('cancels the active request and clears content when closed', async () => {
    vi.useFakeTimers()
    const api = services()
    const pending = deferred<ServiceResult<PreviewData>>()
    vi.mocked(api.preview).mockReturnValue(pending.promise)
    const enabled = ref(true)
    const scope = effectScope()
    const preview = scope.run(() => usePreview(api, enabled, hits, ref(0), ref(1)))!
    await vi.advanceTimersByTimeAsync(120)
    expect(preview.phase.value).toBe('loading')
    enabled.value = false
    await Promise.resolve()
    expect(api.cancelPreview).toHaveBeenCalledWith(1)
    expect(preview.data.value).toBeNull()
    expect(preview.phase.value).toBe('idle')
    pending.resolve({ status: 'cancelled' })
    await Promise.resolve()
    scope.stop()
  })

  it('revokes image object URLs when the preview is disposed', async () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const api = services()
    vi.mocked(api.preview).mockResolvedValue({
      status: 'ok',
      data: { kind: 'image', hit: hits.value[0]!, modifiedAt: null, data: new ArrayBuffer(4) },
    })
    const scope = effectScope()
    const preview = scope.run(() => usePreview(api, ref(true), hits, ref(0), ref(1)))!
    await vi.advanceTimersByTimeAsync(120)
    expect(preview.objectUrl.value).toBe('blob:preview')
    expect(create).toHaveBeenCalledTimes(1)
    scope.stop()
    expect(revoke).toHaveBeenCalledWith('blob:preview')
  })

  it('creates and releases media object URLs with the returned MIME type', async () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:media')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const api = services()
    vi.mocked(api.preview).mockResolvedValue({
      status: 'ok',
      data: {
        kind: 'media',
        hit: hits.value[0]!,
        modifiedAt: null,
        mediaType: 'video',
        mime: 'video/mp4',
        data: new ArrayBuffer(4),
        mode: 'clip',
        clipSeconds: 15,
      },
    })
    const scope = effectScope()
    const preview = scope.run(() => usePreview(api, ref(true), hits, ref(0), ref(1)))!
    await vi.advanceTimersByTimeAsync(120)
    expect(preview.objectUrl.value).toBe('blob:media')
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'video/mp4' }))
    scope.stop()
    expect(revoke).toHaveBeenCalledWith('blob:media')
  })
})
