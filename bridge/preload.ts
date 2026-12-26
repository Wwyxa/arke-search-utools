import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { ArkeClient } from './arke/client'
import { SettingsStore } from './settings/store'
import { PreviewReader } from './preview/reader'
import type { SharpFactory } from './preview/reader'
import type { FFmpegProcess } from './preview/media'
import type { OpenDialogOptions } from './settings/store'
import type {
  ArkeServices,
  MatchWindow,
  OpenedFoldersData,
  SearchData,
  ServiceResult,
  SearchRequestOptions,
  WindowDirectoryState,
} from '../shared/contracts'
import {
  type SearchRequest,
  createSearchRequest,
  createStateRequest,
  isAbsoluteFolderPath,
  isWithinFolder,
  normalizeFolderPath,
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
let latestSearch: { id: number; request: SearchRequest } | null = null
let latestRequestId: number | null = null
let openedFoldersGeneration = 0
let activeOpenedFoldersRequestId: number | null = null
let latestOpenedFolders: { requestId: number; paths: Set<string> } | null = null
const dialogSwitchHost = createDialogSwitchHost(utools)
let resolutionRequestId = 0x7ff00000

async function configuredPath(): Promise<ServiceResult<string>> {
  const result = await settings.getSettings()
  if (result.status !== 'ok') return result
  if (!result.data.arkePath) return { status: 'error', code: 'configuration' }
  return { status: 'ok', data: result.data.arkePath }
}

async function runSearch(
  requestId: number,
  query: string,
  options: SearchRequestOptions = {},
): Promise<ServiceResult<SearchData>> {
  const batch = options.extendSearchId
  const scope = options.scope ?? 'computer'
  const queryError = validateQuery(query, scope === 'folder' && Boolean(options.path))
  if (queryError) return { status: 'error', code: queryError }
  if (scope === 'folder') {
    const folder = options.path
    if (!folder || !isAbsoluteFolderPath(folder)) return { status: 'error', code: 'invalid_query' }
    options = { ...options, path: normalizeFolderPath(folder) }
  }

  const request = createSearchRequest(query, options)
  if (
    batch !== undefined &&
    (batch !== latestSearch?.id ||
      request.query !== latestSearch.request.query ||
      request.scope !== latestSearch.request.scope ||
      request.path !== latestSearch.request.path ||
      request.kind !== latestSearch.request.kind)
  )
    return { status: 'error', code: 'invalid_query' }

  const generation = ++searchGeneration
  latestRequestId = requestId
  if (batch === undefined) {
    latestSearch = null
    previews.invalidate()
  }

  const configured = await configuredPath()
  if (generation !== searchGeneration) return { status: 'cancelled' }
  if (configured.status !== 'ok') return configured

  const result = await client.search(requestId, configured.data, request)
  if (generation !== searchGeneration) return { status: 'cancelled' }
  if (result.status !== 'ok') return result

  const hits = result.data.hits
  if (scope === 'folder') {
    const folder = options.path!
    if (hits.some((hit) => !isWithinFolder(hit.path, folder))) {
      return { status: 'error', code: 'protocol' }
    }
  }

  latestSearch = { id: batch ?? requestId, request }
  previews.setHits(latestSearch.id, hits)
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

function normalizeHwnd(value: number): string {
  return `0x${value.toString(16)}`
}

async function resolveArkeWindowDirectory(window: MatchWindow): Promise<WindowDirectoryState> {
  const configured = await configuredPath()
  if (configured.status !== 'ok') return { status: 'error', code: 'configuration' }
  const result = await client.windows(++resolutionRequestId, configured.data, createStateRequest())
  if (result.status !== 'ok') {
    return { status: 'error', code: result.status === 'error' ? result.code : 'unavailable' }
  }
  const normalizedWindow = normalizeHwnd(window.id)
  const targets = result.data.windows.filter(
    (candidate) => normalizeHwnd(parseInt(candidate.hwnd, 16)) === normalizedWindow,
  )
  if (targets.length !== 1) return { status: 'needs_selection' }
  const target = targets[0]!
  const folder = target.tabs
    .filter((tab) => tab.active)
    .flatMap((tab) => tab.panes)
    .find((pane) => pane.active && pane.location.kind === 'folder')
  if (!folder || typeof folder.location.path !== 'string') return { status: 'needs_selection' }
  const path = normalizeFolderPath(folder.location.path)
  if (!isAbsoluteFolderPath(path)) return { status: 'needs_selection' }
  return {
    status: 'ok',
    path,
    displayName: displayNameForPath(path),
  }
}

function displayNameForPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const driveMatch = /^[a-z]:\\/i.exec(trimmed)
  if (driveMatch && trimmed.length <= 3) return trimmed.toUpperCase()
  const uncMatch = /^\\\\([^\\]+)\\([^\\]+)/i.exec(trimmed)
  if (uncMatch) return `\\\\${uncMatch[1]}\\${uncMatch[2]}`
  const segments = trimmed.split(/[\\/]/).filter(Boolean)
  return segments.at(-1) ?? path
}

const POWERSHELL = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
const EXPLORER_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  '[Console]::InputEncoding=[Text.Encoding]::UTF8',
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  '$j=[Console]::In.ReadToEnd()|ConvertFrom-Json',
  '$s=New-Object -ComObject Shell.Application',
  '$w=$s.Windows()',
  '$m=@()',
  'foreach($x in $w){',
  '  try{',
  '    $d=$x.Document',
  '    if($d -and $d.Folder -and $d.Folder.Self){',
  '      $p=$d.Folder.Self.Path',
  '      if($p -and $p.Length -gt 2 -and $x.HWND -eq $j.id){',
  '        $m+=[pscustomobject]@{path=$p;name=(Split-Path $p -Leaf)}',
  '        break',
  '      }',
  '    }',
  '  }catch{}',
  '}',
  'if($m.Count -eq 0){',
  '  $f=$j.title',
  '  if([string]::IsNullOrWhiteSpace($f)){\'{"status":"needs_selection"}\';exit}',
  "  if($f -match '^(.+?)\\s*\\([^)]*\\)'){$f=$Matches[1]}",
  '  foreach($x in $w){',
  '    try{',
  '      $d=$x.Document',
  '      if($d -and $d.Folder -and $d.Folder.Self){',
  '        $p=$d.Folder.Self.Path',
  '        if($p -and $p.Length -gt 2){',
  '          $l=Split-Path $p -Leaf',
  '          if($l -ieq $f -or $p -ieq $f){$m+=[pscustomobject]@{path=$p;name=$l}}',
  '        }',
  '      }',
  '    }catch{}',
  '  }',
  '  if($m.Count -gt 1){\'{"status":"needs_selection"}\';exit}',
  '}',
  'if($m.Count -eq 1){',
  "  [pscustomobject]@{status='ok';path=$m[0].path;displayName=$m[0].name}|ConvertTo-Json -Compress",
  '}else{',
  "  [pscustomobject]@{status='error';code='window_unavailable'}|ConvertTo-Json -Compress",
  '}',
].join('\r\n')
const ENCODED_EXPLORER_SCRIPT = Buffer.from(EXPLORER_SCRIPT, 'utf16le').toString('base64')

async function resolveExplorerWindowDirectory(window: MatchWindow): Promise<WindowDirectoryState> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn> | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    const chunks: Buffer[] = []
    let bytes = 0

    const finish = (result: WindowDirectoryState) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      child?.kill()
      resolve(result)
    }

    timer = setTimeout(() => finish({ status: 'error', code: 'window_unavailable' }), 5000)

    try {
      child = spawn(
        POWERSHELL,
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', ENCODED_EXPLORER_SCRIPT],
        {
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        },
      )
    } catch {
      finish({ status: 'error', code: 'window_unavailable' })
      return
    }

    const stdout = child.stdout
    const stdin = child.stdin
    if (!stdout || !stdin) {
      finish({ status: 'error', code: 'window_unavailable' })
      return
    }
    stdout.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > 8192) {
        finish({ status: 'error', code: 'window_unavailable' })
        return
      }
      chunks.push(buffer)
    })
    stdin.on('error', () => finish({ status: 'error', code: 'window_unavailable' }))
    child.once('error', () => finish({ status: 'error', code: 'window_unavailable' }))
    child.once('close', () => {
      if (settled) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        finish({ status: 'error', code: 'window_unavailable' })
        return
      }
      try {
        const parsed = JSON.parse(text) as Partial<WindowDirectoryState>
        if (
          parsed.status === 'ok' &&
          typeof parsed.path === 'string' &&
          typeof parsed.displayName === 'string'
        ) {
          const path = normalizeFolderPath(parsed.path)
          if (!isAbsoluteFolderPath(path)) {
            finish({ status: 'error', code: 'window_unavailable' })
          } else {
            finish({ status: 'ok', path, displayName: parsed.displayName })
          }
        } else if (parsed.status === 'needs_selection') {
          finish({ status: 'needs_selection' })
        } else if (parsed.status === 'error' && typeof parsed.code === 'string') {
          finish({ status: 'error', code: parsed.code })
        } else {
          finish({ status: 'error', code: 'window_unavailable' })
        }
      } catch {
        finish({ status: 'error', code: 'window_unavailable' })
      }
    })

    stdin.end(JSON.stringify({ id: window.id, title: window.title }), 'utf8')
  })
}

const services: ArkeServices = {
  loadPreferences: () => settings.loadPreferences(),
  savePreferences: (value) => settings.savePreferences(value),
  getSettings: () => settings.getSettings(),
  discoverArke: () => settings.discoverArke(),
  chooseArke: async () => {
    const result = await settings.chooseArke()
    if (result.status === 'ok') {
      searchGeneration += 1
      latestSearch = null
      openedFoldersGeneration += 1
      activeOpenedFoldersRequestId = null
      latestOpenedFolders = null
      client.cancelAll()
      previews.invalidate()
    }
    return result
  },
  checkConnection: async (requestId) => {
    const configured = await configuredPath()
    if (configured.status !== 'ok') return configured
    const result = await client.checkSearch(
      requestId,
      configured.data,
      createSearchRequest('file:', { limit: 1, scope: 'computer' }),
    )
    return result.status === 'ok' ? { status: 'ok', data: null } : result
  },
  search: runSearch,
  cancelSearch: (requestId) => {
    client.cancel(requestId)
    if (latestRequestId === requestId || latestSearch?.id === requestId) {
      searchGeneration += 1
      latestRequestId = null
      latestSearch = null
      previews.invalidate()
    }
  },
  cancelCheck: (requestId) => client.cancelCheck(requestId),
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
  resolveWindowDirectory: async (window) => {
    const app = window.app.toLowerCase()
    if (app === 'arke.exe') {
      return { status: 'ok', data: await resolveArkeWindowDirectory(window) }
    }
    if (app === 'explorer.exe') {
      return { status: 'ok', data: await resolveExplorerWindowDirectory(window) }
    }
    return { status: 'ok', data: { status: 'needs_selection' } }
  },
  chooseFolder: async () => {
    const configured = await configuredPath()
    if (configured.status !== 'ok') return configured
    const selected = utools.showOpenDialog({
      title: '选择要搜索的文件夹',
      filters: [{ name: '文件夹', extensions: [] }],
      properties: ['openDirectory'],
      defaultPath: configured.data,
    })
    if (!selected?.length) return { status: 'cancelled' }
    return { status: 'ok', data: normalizeFolderPath(selected[0]!) }
  },
  pathExists: async (path) => {
    if (!isAbsoluteFolderPath(path)) return { status: 'error', code: 'invalid_query' }
    try {
      return { status: 'ok', data: (await stat(path)).isDirectory() }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return { status: 'ok', data: false }
      return { status: 'error', code: 'process' }
    }
  },
  preview: (requestId, searchId, index) => previews.preview(requestId, searchId, index),
  cancelPreview: (requestId) => previews.cancel(requestId),
}

window.services = services
