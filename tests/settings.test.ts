import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
  await rm(root, { recursive: true, force: true })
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
