import { describe, expect, it, vi } from 'vitest'
import type { ArkeServices, ServiceResult, SettingsData } from '../shared/contracts'
import { useConnection } from '../src/settings/useConnection'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function mockServices(): ArkeServices {
  return {
    loadPreferences: vi.fn(),
    savePreferences: vi.fn(),
    getSettings: vi.fn<ArkeServices['getSettings']>(),
    chooseArke: vi.fn<ArkeServices['chooseArke']>(),
    discoverArke: vi.fn<ArkeServices['discoverArke']>(),
    checkConnection: vi.fn<ArkeServices['checkConnection']>(),
    search: vi.fn<ArkeServices['search']>(),
    cancelSearch: vi.fn<ArkeServices['cancelSearch']>(),
    cancelCheck: vi.fn<ArkeServices['cancelCheck']>(),
    getOpenedFolders: vi.fn<ArkeServices['getOpenedFolders']>(),
    cancelOpenedFolders: vi.fn<ArkeServices['cancelOpenedFolders']>(),
    switchDialogDirectory: vi.fn<ArkeServices['switchDialogDirectory']>(),
    resolveWindowDirectory: vi.fn(),
    chooseFolder: vi.fn(),
    pathExists: vi.fn(),
    preview: vi.fn<ArkeServices['preview']>(),
    cancelPreview: vi.fn<ArkeServices['cancelPreview']>(),
  }
}

describe('useConnection', () => {
  it('discovers and saves Arke when no configuration exists', async () => {
    const services = mockServices()
    vi.mocked(services.getSettings).mockResolvedValue({ status: 'ok', data: { arkePath: null } })
    vi.mocked(services.discoverArke).mockResolvedValue({
      status: 'ok',
      data: { arkePath: 'D:\\Arke\\arke.exe' },
    })
    const connection = useConnection(services)
    await connection.enter()
    expect(connection.configured.value).toBe(true)
    expect(connection.settings.value.arkePath).toBe('D:\\Arke\\arke.exe')
  })

  it('discards settings from an earlier session', async () => {
    const services = mockServices()
    const first = deferred<ServiceResult<SettingsData>>()
    const second = deferred<ServiceResult<SettingsData>>()
    vi.mocked(services.getSettings)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const connection = useConnection(services)

    const firstEnter = connection.enter()
    connection.leave()
    const secondEnter = connection.enter()
    second.resolve({ status: 'ok', data: { arkePath: 'D:\\new\\arke.exe' } })
    await secondEnter
    first.resolve({ status: 'ok', data: { arkePath: 'D:\\old\\arke.exe' } })
    await firstEnter

    expect(connection.settings.value.arkePath).toBe('D:\\new\\arke.exe')
  })

  it('cancels an active check and ignores its late response', async () => {
    const services = mockServices()
    vi.mocked(services.getSettings).mockResolvedValue({
      status: 'ok',
      data: { arkePath: 'D:\\arke.exe' },
    })
    const pending = deferred<ServiceResult<null>>()
    vi.mocked(services.checkConnection).mockReturnValue(pending.promise)
    const connection = useConnection(services)
    await connection.enter()

    const check = connection.check()
    connection.leave()
    pending.resolve({ status: 'ok', data: null })
    await check

    expect(services.cancelCheck).toHaveBeenCalledWith(1)
    expect(connection.connectionState.value).toBe('idle')
  })

  it('recovers when the bridge rejects instead of returning a result', async () => {
    const services = mockServices()
    vi.mocked(services.getSettings).mockResolvedValue({
      status: 'ok',
      data: { arkePath: 'D:\\arke.exe' },
    })
    vi.mocked(services.checkConnection).mockRejectedValue(new Error('bridge failure'))
    const connection = useConnection(services)
    await connection.enter()
    await connection.check()

    expect(connection.checking.value).toBe(false)
    expect(connection.connectionState.value).toBe('error')
    expect(connection.connectionError.value).toBe('process')
  })

  it('shows connection failures without discarding configuration', async () => {
    const services = mockServices()
    vi.mocked(services.getSettings).mockResolvedValue({
      status: 'ok',
      data: { arkePath: 'D:\\arke.exe' },
    })
    vi.mocked(services.checkConnection).mockResolvedValue({
      status: 'error',
      code: 'unavailable',
    })
    const connection = useConnection(services)
    await connection.enter()
    await connection.check()

    expect(connection.connectionState.value).toBe('error')
    expect(connection.connectionError.value).toBe('unavailable')
    expect(connection.settings.value.arkePath).toBe('D:\\arke.exe')
  })
})
