import { constants, type Stats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import type { Hit, PreviewData, ServiceResult } from '../../shared/contracts'
import { appendHits } from '../../shared/query'
import { isLocalWindowsPath, isSafeFileAttributes, readFileAttributes } from './attributes'
import type { FileAttributes } from './attributes'
import { isAmbiguousMediaPath, MEDIA_SIGNATURE_BYTES, mediaTypeFor, readMedia } from './media'
import type { RunFFmpeg } from './media'
import { archiveFormatFor, listArchive } from './archive'

const TEXT_LIMIT = 64 * 1024
const IMAGE_LIMIT = 16 * 1024 * 1024
const IMAGE_PIXEL_LIMIT = 24_000_000
const IMAGE_EDGE_LIMIT = 1024
const PDF_LIMIT = 32 * 1024 * 1024
const TEXT_EXTENSIONS = new Set([
  'txt',
  'text',
  'md',
  'markdown',
  'mdown',
  'mkdn',
  'mkd',
  'log',
  'csv',
  'tsv',
  'json',
  'jsonl',
  'ndjson',
  'geojson',
  'ipynb',
  'xml',
  'xsl',
  'xslt',
  'svg',
  'yaml',
  'yml',
  'ini',
  'cfg',
  'conf',
  'toml',
  'hcl',
  'tf',
  'properties',
  'env',
  'http',
  'rest',
  'diff',
  'patch',
  'lock',
  'srt',
  'vtt',
  'tex',
  'bib',
  'js',
  'mjs',
  'cjs',
  'ts',
  'mts',
  'cts',
  'jsx',
  'tsx',
  'vue',
  'svelte',
  'astro',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'py',
  'pyw',
  'pyi',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'c++',
  'hpp',
  'hxx',
  'h++',
  'm',
  'mm',
  'cs',
  'cshtml',
  'razor',
  'php',
  'rb',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'psm1',
  'psd1',
  'bat',
  'cmd',
  'sql',
  'graphql',
  'gql',
  'lua',
  'pl',
  'pm',
  'r',
  'rmd',
  'swift',
  'dart',
  'ex',
  'exs',
  'erl',
  'hrl',
  'clj',
  'cljs',
  'cljc',
  'edn',
  'scala',
  'sc',
  'hs',
  'lhs',
  'ml',
  'mli',
  'fs',
  'fsx',
  'fsi',
  'vb',
  'vbs',
  'asm',
  's',
  'dockerfile',
  'gitignore',
  'editorconfig',
])
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown', 'mkdn', 'mkd'])
const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'avif',
  'ico',
  'svg',
])
const TEXT_NAMES = new Set([
  'dockerfile',
  'makefile',
  'gnumakefile',
  'readme',
  'license',
  'copying',
  'notice',
  'gitignore',
  'gitattributes',
  'gitmodules',
  'gitconfig',
  'dockerignore',
  'editorconfig',
  'env',
  '.env',
  '.gitignore',
  '.gitattributes',
  '.gitmodules',
  '.gitconfig',
  '.dockerignore',
  '.editorconfig',
  '.npmrc',
  '.nvmrc',
  '.prettierrc',
  '.eslintrc',
  '.babelrc',
  '.bashrc',
  '.zshrc',
  'cmakelists.txt',
  'gemfile',
  'rakefile',
  'procfile',
  'brewfile',
  'vagrantfile',
  'justfile',
  'taskfile',
])

export interface SharpInstance {
  rotate(): SharpInstance
  resize(options: {
    width: number
    height: number
    fit: 'inside'
    withoutEnlargement: boolean
  }): SharpInstance
  png(): SharpInstance
  toBuffer(): Promise<Buffer>
}

export type SharpFactory = (
  input: Uint8Array,
  options: { limitInputPixels: number; failOn: 'error' },
) => SharpInstance

export interface PreviewReaderOptions {
  sharp: SharpFactory
  readAttributes?: (filePath: string, signal?: AbortSignal) => Promise<FileAttributes | null>
  tempDir?: () => string
  runFFmpeg?: RunFFmpeg
  timeoutMs?: number
}

interface ActivePreview {
  cancelled: boolean
  controller: AbortController
}

function extension(filePath: string): string {
  const name = path.win32.basename(filePath).toLowerCase()
  if (TEXT_NAMES.has(name) || name.startsWith('.env.'))
    return name.startsWith('.env.') ? '.env' : name
  const dot = name.lastIndexOf('.')
  return dot >= 0 && dot < name.length - 1 ? name.slice(dot + 1) : ''
}

function info(hit: Hit, reason: string, modifiedAt: string | null = null): PreviewData {
  return { kind: 'info', hit, modifiedAt, reason }
}

async function readPrefix(handle: FileHandle, limit: number, size: number) {
  const buffer = Buffer.alloc(Math.min(limit + 1, Math.max(1, size + 1)))
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
  return {
    bytes: buffer.subarray(0, Math.min(bytesRead, limit)),
    truncated: bytesRead > limit,
  }
}

function decodeText(bytes: Buffer, truncated: boolean) {
  if (bytes.includes(0)) return null
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return null
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let start = 0
  let end = bytes.length
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return {
        text: decoder.decode(bytes.subarray(start, end)),
        truncated,
      }
    } catch {
      if (!truncated || end <= start) return null
      end -= 1
    }
  }
  return null
}

function sameFile(before: Stats, after: Stats): boolean {
  return before.dev === after.dev && before.ino === after.ino
}

export class PreviewReader {
  private readonly sharp: SharpFactory
  private readonly attributes: (
    filePath: string,
    signal?: AbortSignal,
  ) => Promise<FileAttributes | null>
  private readonly tempDir: (() => string) | undefined
  private readonly runFFmpeg: RunFFmpeg | undefined
  private readonly timeoutMs: number
  private tempDirPath: string | null = null
  private latest: { searchId: number; hits: Hit[] } | null = null
  private readonly active = new Map<number, ActivePreview>()

  constructor(options: PreviewReaderOptions) {
    this.sharp = options.sharp
    this.attributes = options.readAttributes ?? readFileAttributes
    this.tempDir = options.tempDir
    this.runFFmpeg = options.runFFmpeg
    this.timeoutMs = options.timeoutMs ?? 2000
  }

  setHits(searchId: number, hits: Hit[]): void {
    this.latest = {
      searchId,
      hits: this.latest?.searchId === searchId ? appendHits(this.latest.hits, hits) : hits,
    }
  }

  private previewTempDir(): string {
    if (this.tempDirPath === null) this.tempDirPath = this.tempDir!()
    return this.tempDirPath
  }

  invalidate(): void {
    this.latest = null
    for (const entry of this.active.values()) {
      entry.cancelled = true
      entry.controller.abort()
    }
  }

  cancel(requestId: number): void {
    const entry = this.active.get(requestId)
    if (entry) {
      entry.cancelled = true
      entry.controller.abort()
    }
  }

  async preview(
    requestId: number,
    searchId: number,
    index: number,
  ): Promise<ServiceResult<PreviewData>> {
    if (
      !Number.isSafeInteger(requestId) ||
      requestId <= 0 ||
      !Number.isSafeInteger(searchId) ||
      searchId <= 0 ||
      !Number.isInteger(index) ||
      index < 0 ||
      this.latest?.searchId !== searchId
    ) {
      return { status: 'error', code: 'invalid_query' }
    }
    const hit = this.latest.hits[index]
    if (!hit) return { status: 'error', code: 'invalid_query' }
    const entry: ActivePreview = { cancelled: false, controller: new AbortController() }
    this.active.set(requestId, entry)
    const timeoutMs = mediaTypeFor(hit.path) ? 60_000 : this.timeoutMs
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([
        this.read(hit, entry.controller.signal),
        new Promise<ServiceResult<PreviewData>>((resolve) => {
          timer = setTimeout(() => resolve({ status: 'error', code: 'timeout' }), timeoutMs)
        }),
      ])
      return entry.cancelled ? { status: 'cancelled' } : result
    } catch {
      return entry.cancelled ? { status: 'cancelled' } : { status: 'error', code: 'process' }
    } finally {
      if (timer) clearTimeout(timer)
      entry.controller.abort()
      this.active.delete(requestId)
    }
  }

  private async read(hit: Hit, signal: AbortSignal): Promise<ServiceResult<PreviewData>> {
    if (hit.isDir) return { status: 'ok', data: info(hit, '文件夹不提供内容预览') }
    if (!isLocalWindowsPath(hit.path)) {
      return { status: 'ok', data: info(hit, '仅预览本地磁盘中的普通文件') }
    }
    let before: Stats
    try {
      before = await lstat(hit.path)
    } catch {
      return { status: 'error', code: 'process' }
    }
    const modifiedAt = before.mtime.toISOString()
    if (before.isSymbolicLink() || !before.isFile()) {
      return { status: 'ok', data: info(hit, '仅预览本地磁盘中的普通文件', modifiedAt) }
    }
    const attributes = await this.attributes(hit.path, signal)
    if (!isSafeFileAttributes(attributes)) {
      return {
        status: 'ok',
        data: info(hit, '文件可能位于云端、网络或可移动磁盘，未读取内容', modifiedAt),
      }
    }

    const ext = extension(hit.path)
    const markdownFile = MARKDOWN_EXTENSIONS.has(ext)
    const textFile = markdownFile || TEXT_EXTENSIONS.has(ext) || TEXT_NAMES.has(ext)
    const mediaType = mediaTypeFor(hit.path)
    const archiveFormat = archiveFormatFor(hit.path)
    const imageFile = IMAGE_EXTENSIONS.has(ext)
    const pdfFile = ext === 'pdf'
    if (!textFile && !imageFile && !pdfFile && !mediaType && !archiveFormat) {
      return { status: 'ok', data: info(hit, '暂不支持预览此文件格式', modifiedAt) }
    }
    if (imageFile && before.size > IMAGE_LIMIT) {
      return { status: 'ok', data: info(hit, '图片超过 16 MiB，未读取内容', modifiedAt) }
    }
    if (pdfFile && before.size > PDF_LIMIT) {
      return { status: 'ok', data: info(hit, 'PDF 超过 32 MiB，未读取内容', modifiedAt) }
    }
    if (archiveFormat) return await listArchive(hit.path, hit, modifiedAt, signal)

    let handle: FileHandle
    try {
      handle = await open(hit.path, constants.O_RDONLY)
    } catch {
      return { status: 'error', code: 'process' }
    }
    try {
      const current = await handle.stat()
      if (!current.isFile() || !sameFile(before, current)) {
        return { status: 'ok', data: info(hit, '文件已在读取前发生变化，请重试', modifiedAt) }
      }
      const ambiguousMedia = isAmbiguousMediaPath(hit.path)
      const probe = ambiguousMedia
        ? await readPrefix(handle, MEDIA_SIGNATURE_BYTES, current.size)
        : null
      const mediaType = mediaTypeFor(hit.path, probe?.bytes)
      if (mediaType) {
        if (!this.tempDir || !this.runFFmpeg) {
          return { status: 'ok', data: info(hit, '音视频预览当前不可用', modifiedAt) }
        }
        return await readMedia(handle, hit.path, current.size, hit, modifiedAt, {
          tempDir: () => this.previewTempDir(),
          runFFmpeg: this.runFFmpeg,
          signal,
        })
      }
      if (probe && !textFile) {
        return {
          status: 'ok',
          data: info(hit, '文件内容与音视频扩展名不匹配，未按音视频读取', modifiedAt),
        }
      }
      if (pdfFile) {
        const prefix = await readPrefix(handle, PDF_LIMIT, current.size)
        if (prefix.truncated) {
          return { status: 'ok', data: info(hit, 'PDF 超过 32 MiB，未读取内容', modifiedAt) }
        }
        return {
          status: 'ok',
          data: { kind: 'pdf', hit, modifiedAt, data: Uint8Array.from(prefix.bytes).buffer },
        }
      }
      if (IMAGE_EXTENSIONS.has(ext)) {
        const prefix = await readPrefix(handle, IMAGE_LIMIT, current.size)
        if (prefix.truncated) {
          return { status: 'ok', data: info(hit, '图片超过 16 MiB，未读取内容', modifiedAt) }
        }
        try {
          const output = await this.sharp(prefix.bytes, {
            limitInputPixels: IMAGE_PIXEL_LIMIT,
            failOn: 'error',
          })
            .rotate()
            .resize({
              width: IMAGE_EDGE_LIMIT,
              height: IMAGE_EDGE_LIMIT,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .png()
            .toBuffer()
          return {
            status: 'ok',
            data: { kind: 'image', hit, modifiedAt, data: Uint8Array.from(output).buffer },
          }
        } catch {
          return { status: 'ok', data: info(hit, '图片无法解码或超出安全限制', modifiedAt) }
        }
      }
      const prefix = await readPrefix(handle, TEXT_LIMIT, current.size)
      const decoded = decodeText(prefix.bytes, prefix.truncated)
      if (!decoded) {
        return { status: 'ok', data: info(hit, '文件不是有效的 UTF-8 文本', modifiedAt) }
      }
      return {
        status: 'ok',
        data: { kind: markdownFile ? 'markdown' : 'text', hit, modifiedAt, ...decoded },
      }
    } finally {
      await handle.close().catch(() => undefined)
    }
  }
}
