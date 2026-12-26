import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import type { ArkeServices, OpenedFoldersData, ServiceResult } from '../shared/contracts'
import { useDialogDirectorySwitch } from '../src/dialog/useDialogDirectorySwitch'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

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
    getOpenedFolders: vi.fn<ArkeServices['getOpenedFolders']>(),
    cancelOpenedFolders: vi.fn<ArkeServices['cancelOpenedFolders']>(),
    switchDialogDirectory: vi.fn<ArkeServices['switchDialogDirectory']>(),
    resolveWindowDirectory: vi.fn(),
    chooseFolder: vi.fn(),
    pathExists: vi.fn(),
    preview: vi.fn(),
    cancelPreview: vi.fn(),
  }
}

async function settle() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
}

afterEach(() => vi.unstubAllGlobals())

describe('useDialogDirectorySwitch', () => {
  it('filters opened folders and switches only the selected snapshot entry', async () => {
    const setSubInput = vi.fn((_callback: (details: { text: string }) => void) => true)
    vi.stubGlobal('utools', {
      setSubInput,
      removeSubInput: vi.fn(),
      copyText: vi.fn(() => true),
    })
    const api = services()
    vi.mocked(api.getOpenedFolders).mockResolvedValue({
      status: 'ok',
      data: {
        folders: [
          { path: 'D:\\Work', active: true },
          { path: 'E:\\Backup', active: false },
        ],
      },
    })
    vi.mocked(api.switchDialogDirectory).mockResolvedValue({ status: 'ok', data: null })
    const scope = effectScope()
    const directory = scope.run(() => useDialogDirectorySwitch(api, ref(true)))!

    directory.start()
    await settle()
    expect(directory.phase.value).toBe('ready')
    expect(directory.selected.value?.path).toBe('D:\\Work')

    const onInput = setSubInput.mock.calls[0]![0]
    onInput({ text: 'backup' })
    await nextTick()
    expect(directory.visibleFolders.value.map((folder) => folder.path)).toEqual(['E:\\Backup'])

    await directory.switchSelected()
    expect(api.switchDialogDirectory).toHaveBeenCalledWith(1, 'E:\\Backup')
    directory.leave()
    expect(api.cancelOpenedFolders).toHaveBeenCalledWith(1)
    scope.stop()
  })

  it('selects the active folder first when it is not the first row', async () => {
    vi.stubGlobal('utools', {
      setSubInput: vi.fn(() => true),
      removeSubInput: vi.fn(),
      copyText: vi.fn(() => true),
    })
    const api = services()
    vi.mocked(api.getOpenedFolders).mockResolvedValue({
      status: 'ok',
      data: {
        folders: [
          { path: 'D:\\Other', active: false },
          { path: 'D:\\Work', active: true },
        ],
      },
    })
    const scope = effectScope()
    const directory = scope.run(() => useDialogDirectorySwitch(api, ref(true)))!

    directory.start()
    await settle()
    expect(directory.selected.value?.path).toBe('D:\\Work')
    directory.leave()
    scope.stop()
  })

  it('cancels an active read and ignores its late response', async () => {
    vi.stubGlobal('utools', {
      setSubInput: vi.fn(() => true),
      removeSubInput: vi.fn(),
      copyText: vi.fn(() => true),
    })
    const pending = deferred<ServiceResult<OpenedFoldersData>>()
    const api = services()
    vi.mocked(api.getOpenedFolders).mockReturnValue(pending.promise)
    const scope = effectScope()
    const directory = scope.run(() => useDialogDirectorySwitch(api, ref(true)))!

    directory.start()
    directory.leave()
    expect(api.cancelOpenedFolders).toHaveBeenCalledWith(1)
    pending.resolve({
      status: 'ok',
      data: { folders: [{ path: 'D:\\Late', active: false }] },
    })
    await settle()
    expect(directory.folders.value).toEqual([])
    expect(directory.phase.value).toBe('idle')
    scope.stop()
  })
})
