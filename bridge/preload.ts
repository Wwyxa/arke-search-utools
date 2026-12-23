import { ArkeClient } from './arke/client'
import { SettingsStore } from './settings/store'
import { PreviewReader } from './preview/reader'
import type { SharpFactory } from './preview/reader'
import type { FFmpegProcess } from './preview/media'
import type { OpenDialogOptions } from './settings/store'
import type {
  ArkeServices,
  OpenedFoldersData,
  SearchData,
  ServiceResult,
} from '../shared/contracts'
import {
  createSearchRequest,
  createStateRequest,
  SEARCH_PAGE_SIZE,
  validateQuery,
} from '../shared/query'
import { createDialogSwitchHost, switchDialogDirectory as switchDirectory } from './dialog/switch'

declare const utools: {
  getPluginLocalDataPath(): string
  showOpenDialog(options: OpenDialogOptions): string[] | undefined
  sharp: SharpFactory
  getPluginTempPath(): string
  runFFmpeg(args: string[]): FFmpegProcess
  hideMainWindow(): boolean
  outPlugin(): void
  simulateKeyboardTap(key: string, ...modifiers: string[]): void
  copyText(text: string): boolean
}
declare const window: { services: ArkeServices }

const settings = new SettingsStore(utools)
const client = new ArkeClient()
const previews = new PreviewReader({
  sharp: (input, options) => utools.sharp(input, options),
  tempDir: () => utools.getPluginTempPath(),
  runFFmpeg: (args) => utools.runFFmpeg(args),
})
let searchGeneration = 0
let latestSearchId: number | null = null
let openedFoldersGeneration = 0
let activeOpenedFoldersRequestId: number | null = null
let latestOpenedFolders: { requestId: number; paths: Set<string> } | null = null
const dialogSwitchHost = createDialogSwitchHost(utools)

async function configuredPath(): Promise<ServiceResult<string>> {
  const result = await settings.getSettings()
  if (result.status !== 'ok') return result
  if (!result.data.arkePath) return { status: 'error', code: 'configuration' }
  return { status: 'ok', data: result.data.arkePath }
}

async function runSearch(
  requestId: number,
  query: string,
  limit: number,
  retainHits = true,
): Promise<ServiceResult<SearchData>> {
  const generation = ++searchGeneration
  latestSearchId = requestId
  previews.invalidate()
  const queryError = validateQuery(query)
  if (queryError) return { status: 'error', code: queryError }
  const configured = await configuredPath()
  if (configured.status !== 'ok') return configured
  const result = await client.search(requestId, configured.data, createSearchRequest(query, limit))
  if (generation === searchGeneration && retainHits && result.status === 'ok') {
    previews.setHits(requestId, result.data.hits)
  }
  return result
}

async function runOpenedFolders(requestId: number): Promise<ServiceResult<OpenedFoldersData>> {
  const generation = ++openedFoldersGeneration
  activeOpenedFoldersRequestId = requestId
  latestOpenedFolders = null
  const configured = await configuredPath()
  if (generation !== openedFoldersGeneration) return { status: 'cancelled' }
  if (configured.status !== 'ok') {
    activeOpenedFoldersRequestId = null
    return configured
  }
  const result = await client.state(requestId, configured.data, createStateRequest())
  if (generation !== openedFoldersGeneration) return { status: 'cancelled' }
  activeOpenedFoldersRequestId = null
  if (result.status === 'ok') {
    latestOpenedFolders = {
      requestId,
      paths: new Set(result.data.folders.map((folder) => folder.path)),
    }
  }
  return result
}

const services: ArkeServices = {
  getSettings: () => settings.getSettings(),
  discoverArke: () => settings.discoverArke(),
  chooseArke: async () => {
    const result = await settings.chooseArke()
    if (result.status === 'ok') {
      searchGeneration += 1
      latestSearchId = null
      openedFoldersGeneration += 1
      activeOpenedFoldersRequestId = null
      latestOpenedFolders = null
      client.cancelAll()
      previews.invalidate()
    }
    return result
  },
  checkConnection: async (requestId) => {
    const result = await runSearch(requestId, 'file:', 1, false)
    return result.status === 'ok' ? { status: 'ok', data: null } : result
  },
  search: (requestId, query, limit = SEARCH_PAGE_SIZE) => runSearch(requestId, query, limit),
  cancelSearch: (requestId) => {
    client.cancel(requestId)
    if (latestSearchId === requestId) {
      searchGeneration += 1
      latestSearchId = null
      previews.invalidate()
    }
  },
  getOpenedFolders: (requestId) => runOpenedFolders(requestId),
  cancelOpenedFolders: (requestId) => {
    client.cancelState(requestId)
    if (activeOpenedFoldersRequestId === requestId) {
      openedFoldersGeneration += 1
      activeOpenedFoldersRequestId = null
    }
    if (latestOpenedFolders?.requestId === requestId) latestOpenedFolders = null
  },
  switchDialogDirectory: async (requestId, path) => {
    if (latestOpenedFolders?.requestId !== requestId || !latestOpenedFolders.paths.has(path)) {
      return { status: 'error', code: 'protocol' }
    }
    return switchDirectory(dialogSwitchHost, path)
  },
  preview: (requestId, searchId, index) => previews.preview(requestId, searchId, index),
  cancelPreview: (requestId) => previews.cancel(requestId),
}

window.services = services
