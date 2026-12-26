import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreferences } from '../src/settings/usePreferences'
import { useSavedFilters } from '../src/search/useSavedFilters'
import type { SettingsHost } from '../bridge/settings/store'
import { SettingsStore } from '../bridge/settings/store'

class FakeHost implements SettingsHost {
  selection: string[] | undefined
  readonly dataPath: string

  constructor(dataPath: string) {
    this.dataPath = dataPath
  }

  getPluginLocalDataPath(): string {
    return this.dataPath
  }

  showOpenDialog(): string[] | undefined {
    return this.selection
  }
}

let root: string
let host: FakeHost
let arkePath: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'arke-settings-'))
  host = new FakeHost(path.join(root, 'data'))
  arkePath = path.join(root, 'arke.exe')
  await writeFile(arkePath, '')
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

describe('local preferences', () => {
  it('restores migrated settings and new bookmarks from disk without browser storage', () => {
    const folder = { id: 'a', name: '代码', scope: 'folder', path: 'D:\\My Projects' }
    const legacy = new Map([
      ['theme', 'dark'],
      ['savedFilters', JSON.stringify([{ ...folder, text: '"D:\\My Projects" ext:ts' }, null])],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => legacy.get(key) ?? null,
      removeItem: (key: string) => legacy.delete(key),
    })
    const prefs = usePreferences(new SettingsStore(host))
    expect([...legacy.keys()]).toEqual(['savedFilters'])
    const query = { text: '', scope: 'folder', path: 'D:\\Work', kind: 'file' } as const
    useSavedFilters(prefs).save('文件', query)
    vi.unstubAllGlobals()
    expect(usePreferences(new SettingsStore(host)).data.value).toMatchObject({
      theme: 'dark',
      savedFilters: [
        { ...folder, text: 'ext:ts' },
        { name: '文件', ...query },
      ],
    })
  })

  it('does not acknowledge failed saves or discard legacy values', () => {
    const removeItem = vi.fn()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'theme' ? 'dark' : null),
      removeItem,
    })
    const prefs = usePreferences({
      loadPreferences: () => ({ status: 'ok', data: null }),
      savePreferences: () => ({ status: 'error', code: 'configuration' }),
    })
    expect(removeItem).not.toHaveBeenCalled()
    expect(prefs.update({ theme: 'light' })).toBe(false)
    expect(prefs.data.value.theme).toBe('dark')
    expect(prefs.error.value).toBeTruthy()
  })

  it('keeps unreadable or incompatible preference files intact', async () => {
    await mkdir(host.dataPath)
    const file = path.join(host.dataPath, 'preferences.json')
    for (const value of [
      '{broken',
      '{"version":2}',
      '{"version":1,"savedFilters":[{"path":null}]}',
    ]) {
      await writeFile(file, value)
      const prefs = usePreferences(new SettingsStore(host))
      expect(prefs.update({ theme: 'dark' })).toBe(false)
      expect(await readFile(file, 'utf8')).toBe(value)
    }
  })
})

describe('SettingsStore', () => {
  it('discovers a PATH installation and persists it automatically', async () => {
    const pathDirectory = path.join(root, 'bin')
    await mkdir(pathDirectory)
    const discovered = path.join(pathDirectory, 'arke.exe')
    await writeFile(discovered, '')
    const store = new SettingsStore({
      getPluginLocalDataPath: () => host.dataPath,
      showOpenDialog: () => undefined,
      platform: 'win32',
      env: { LOCALAPPDATA: path.join(root, 'local'), PATH: pathDirectory },
    })
    await expect(store.discoverArke()).resolves.toEqual({
      status: 'ok',
      data: { arkePath: discovered },
    })
    await expect(store.getSettings()).resolves.toEqual({
      status: 'ok',
      data: { arkePath: discovered },
    })
  })

  it('prefers a saved valid path over discovery', async () => {
    host.selection = [arkePath]
    await new SettingsStore(host).chooseArke()
    const store = new SettingsStore({
      getPluginLocalDataPath: () => host.dataPath,
      showOpenDialog: () => undefined,
      platform: 'win32',
      env: { LOCALAPPDATA: root, PATH: root },
    })
    await expect(store.discoverArke()).resolves.toEqual({
      status: 'ok',
      data: { arkePath: arkePath },
    })
  })
  it('persists a valid selection and preserves it when selection is cancelled', async () => {
    const store = new SettingsStore(host)
    host.selection = [arkePath]
    await expect(store.chooseArke()).resolves.toEqual({
      status: 'ok',
      data: { arkePath },
    })
    host.selection = undefined
    await expect(store.chooseArke()).resolves.toEqual({
      status: 'ok',
      data: { arkePath },
    })
    await expect(store.getSettings()).resolves.toEqual({
      status: 'ok',
      data: { arkePath },
    })
  })

  it('reports corrupt configuration without overwriting it', async () => {
    const dataPath = host.getPluginLocalDataPath()
    await mkdir(dataPath, { recursive: true })
    await writeFile(path.join(dataPath, 'settings.json'), '{broken')
    const store = new SettingsStore(host)
    await expect(store.getSettings()).resolves.toEqual({
      status: 'error',
      code: 'configuration',
    })
    host.selection = undefined
    await expect(store.chooseArke()).resolves.toEqual({
      status: 'error',
      code: 'configuration',
    })
    await expect(readFile(path.join(dataPath, 'settings.json'), 'utf8')).resolves.toBe('{broken')
  })

  it('reports write failures and preserves the original target', async () => {
    const dataPath = host.getPluginLocalDataPath()
    await mkdir(dataPath, { recursive: true })
    const target = path.join(dataPath, 'settings.json')
    await mkdir(target)
    host.selection = [arkePath]

    await expect(new SettingsStore(host).chooseArke()).resolves.toEqual({
      status: 'error',
      code: 'configuration',
    })
    await expect(readdir(target)).resolves.toEqual([])
  })

  it('rejects invalid selections without changing the saved path', async () => {
    const store = new SettingsStore(host)
    host.selection = [arkePath]
    await store.chooseArke()
    host.selection = [path.join(root, 'missing.exe')]
    await expect(store.chooseArke()).resolves.toEqual({
      status: 'error',
      code: 'configuration',
    })
    await expect(store.getSettings()).resolves.toEqual({
      status: 'ok',
      data: { arkePath },
    })
  })
})
