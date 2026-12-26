import type { Preferences } from './preferences'

export type ArkeErrorCode =
  | 'configuration'
  | 'process'
  | 'invalid_query'
  | 'content_unsupported'
  | 'incompatible'
  | 'unavailable'
  | 'timeout'
  | 'output_limit'
  | 'protocol'
  | 'switch_failed'
  | 'directory_missing'
  | 'window_unavailable'

export type ServiceResult<T> =
  { status: 'ok'; data: T } | { status: 'cancelled' } | { status: 'error'; code: ArkeErrorCode }

export interface Hit {
  path: string
  isDir: boolean
  size: number | null
}

export interface SearchData {
  hits: Hit[]
  more: boolean
  total: number | null
  legacyStats?: boolean
}

export type SearchScope = 'computer' | 'folder'
export type SearchKind = 'file' | 'folder'

export interface SearchRequestOptions {
  extendSearchId?: number
  scope?: SearchScope
  path?: string
  kind?: SearchKind
  limit?: number
}

export interface OpenedFolder {
  path: string
  active: boolean
}

export interface OpenedFoldersData {
  folders: OpenedFolder[]
}

export interface WindowPaneSnapshot {
  active: boolean
  location: { kind: string; path?: string }
}

export interface WindowTabSnapshot {
  active: boolean
  panes: WindowPaneSnapshot[]
}

export interface WindowSnapshot {
  hwnd: string
  active: boolean
  tabs: WindowTabSnapshot[]
}

export type WindowDirectoryState =
  | { status: 'ok'; path: string; displayName: string }
  | { status: 'error'; code: ArkeErrorCode }
  | { status: 'needs_selection' }

interface PreviewBase {
  hit: Hit
  modifiedAt: string | null
}

export interface ArchiveEntry {
  path: string
  isDir: boolean
}

export type PreviewData =
  | (PreviewBase & { kind: 'info'; reason: string })
  | (PreviewBase & { kind: 'text'; text: string; truncated: boolean })
  | (PreviewBase & { kind: 'markdown'; text: string; truncated: boolean })
  | (PreviewBase & { kind: 'image'; data: ArrayBuffer })
  | (PreviewBase & { kind: 'pdf'; data: ArrayBuffer })
  | (PreviewBase & { kind: 'archive'; format: string; entries: ArchiveEntry[]; truncated: boolean })
  | (PreviewBase & {
      kind: 'media'
      mediaType: 'video' | 'audio'
      mime: string
      data: ArrayBuffer
      mode: 'full' | 'clip'
      clipSeconds: number | null
    })

export interface SettingsData {
  arkePath: string | null
}

export interface MatchFile {
  isFile: boolean
  isDirectory: boolean
  name: string
  path: string
}

export interface MatchWindow {
  id: number
  title: string
  x: number
  y: number
  width: number
  height: number
  appPath: string
  pid: number
  app: string
}

export interface ArkeServices {
  loadPreferences(): ServiceResult<Preferences | null>
  savePreferences(value: Preferences): ServiceResult<null>
  getSettings(): Promise<ServiceResult<SettingsData>>
  discoverArke(): Promise<ServiceResult<SettingsData>>
  chooseArke(): Promise<ServiceResult<SettingsData>>
  checkConnection(requestId: number): Promise<ServiceResult<null>>
  search(
    requestId: number,
    query: string,
    options?: SearchRequestOptions,
  ): Promise<ServiceResult<SearchData>>
  cancelSearch(requestId: number): void
  cancelCheck(requestId: number): void
  getOpenedFolders(requestId: number): Promise<ServiceResult<OpenedFoldersData>>
  cancelOpenedFolders(requestId: number): void
  switchDialogDirectory(requestId: number, path: string): Promise<ServiceResult<null>>
  resolveWindowDirectory(
    window: MatchWindow,
  ): Promise<
    { status: 'ok'; data: WindowDirectoryState } | { status: 'error'; code: ArkeErrorCode }
  >
  chooseFolder(): Promise<ServiceResult<string>>
  pathExists(path: string): Promise<ServiceResult<boolean>>
  preview(requestId: number, searchId: number, index: number): Promise<ServiceResult<PreviewData>>
  cancelPreview(requestId: number): void
}
