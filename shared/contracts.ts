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

export type ServiceResult<T> =
  { status: 'ok'; data: T } | { status: 'cancelled' } | { status: 'error'; code: ArkeErrorCode }

export interface Hit {
  path: string
  isDir: boolean
  size: number | null
}

export interface SearchData {
  hits: Hit[]
}

export interface OpenedFolder {
  path: string
  active: boolean
}

export interface OpenedFoldersData {
  folders: OpenedFolder[]
}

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

export interface ArkeServices {
  getSettings(): Promise<ServiceResult<SettingsData>>
  discoverArke(): Promise<ServiceResult<SettingsData>>
  chooseArke(): Promise<ServiceResult<SettingsData>>
  checkConnection(requestId: number): Promise<ServiceResult<null>>
  search(requestId: number, query: string, limit?: number): Promise<ServiceResult<SearchData>>
  cancelSearch(requestId: number): void
  getOpenedFolders(requestId: number): Promise<ServiceResult<OpenedFoldersData>>
  cancelOpenedFolders(requestId: number): void
  switchDialogDirectory(requestId: number, path: string): Promise<ServiceResult<null>>
  preview(requestId: number, searchId: number, index: number): Promise<ServiceResult<PreviewData>>
  cancelPreview(requestId: number): void
}
