import { randomUUID } from 'node:crypto'
import { readFile, rm, stat } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'
import type { Hit, PreviewData, ServiceResult } from '../../shared/contracts'

export const FULL_MEDIA_LIMIT = 128 * 1024 * 1024
export const CLIP_OUTPUT_LIMIT = 16 * 1024 * 1024
export const VIDEO_CLIP_SECONDS = 15
export const AUDIO_CLIP_SECONDS = 30

export const MEDIA_SIGNATURE_BYTES = 1024

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'mkv',
  'avi',
  'mov',
  'wmv',
  'flv',
  'webm',
  'mpg',
  'mpeg',
  'mpe',
  'ts',
  'm2ts',
  'mts',
  'm2v',
  '3gp',
  'ogv',
  'vob',
  'f4v',
])
const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'wav',
  'ogg',
  'oga',
  'weba',
  'm4a',
  'aac',
  'wma',
  'opus',
  'aiff',
  'aif',
  'aifc',
  'ape',
  'amr',
  'ac3',
  'mid',
  'midi',
])
// These extensions can belong to non-media files, so their signatures are checked before playback.
const AMBIGUOUS_MEDIA_EXTENSIONS = new Set(['ts', 'ogg', 'webm'])
const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  webm: 'video/webm',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  mpe: 'video/mpeg',
  m2v: 'video/mpeg',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  mts: 'video/mp2t',
  '3gp': 'video/3gpp',
  ogv: 'video/ogg',
  vob: 'video/mpeg',
  f4v: 'video/mp4',
}
const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  weba: 'audio/webm',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wma: 'audio/x-ms-wma',
  opus: 'audio/ogg',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  aifc: 'audio/aiff',
  ape: 'audio/x-ape',
  amr: 'audio/amr',
  ac3: 'audio/ac3',
  mid: 'audio/midi',
  midi: 'audio/midi',
}

export interface FFmpegProcess extends Promise<void> {
  kill(): void
  quit(): void
}

export type RunFFmpeg = (args: string[]) => FFmpegProcess

export interface MediaReadOptions {
  tempDir: () => string
  runFFmpeg: RunFFmpeg
  signal: AbortSignal
}

export function isAmbiguousMediaPath(filePath: string): boolean {
  return AMBIGUOUS_MEDIA_EXTENSIONS.has(path.win32.extname(filePath).slice(1).toLowerCase())
}

function hasMpegTsSignature(bytes: Uint8Array): boolean {
  // MPEG-TS packets start with 0x47 and are normally 188 bytes long.
  if (bytes.length < 189 || bytes[0] !== 0x47 || bytes[188] !== 0x47) return false
  for (let offset = 0; offset + 188 < bytes.length; offset += 188) {
    if (bytes[offset] !== 0x47) return false
    if (offset + 189 < bytes.length && bytes[offset + 188] !== 0x47) return false
  }
  return true
}

export function mediaTypeFor(filePath: string, signature?: Uint8Array): 'video' | 'audio' | null {
  const name = path.win32.basename(filePath).toLowerCase()
  const dot = name.lastIndexOf('.')
  const extension = dot > 0 ? name.slice(dot + 1) : ''
  if (VIDEO_EXTENSIONS.has(extension)) {
    if (signature && extension === 'webm') {
      return bytesStartWith(signature, [0x1a, 0x45, 0xdf, 0xa3]) ? 'video' : null
    }
    if (signature && extension === 'ts') return hasMpegTsSignature(signature) ? 'video' : null
    return 'video'
  }
  if (AUDIO_EXTENSIONS.has(extension)) {
    if (signature && extension === 'ogg') {
      return bytesStartWith(signature, [0x4f, 0x67, 0x67, 0x53]) ? 'audio' : null
    }
    return 'audio'
  }
  return null
}

function bytesStartWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte)
}

function info(hit: Hit, modifiedAt: string | null, reason: string): ServiceResult<PreviewData> {
  return { status: 'ok', data: { kind: 'info', hit, modifiedAt, reason } }
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return Uint8Array.from(buffer).buffer
}

async function readFull(
  handle: FileHandle,
  size: number,
  hit: Hit,
  modifiedAt: string | null,
  mediaType: 'video' | 'audio',
  mime: string,
): Promise<ServiceResult<PreviewData>> {
  const buffer = Buffer.alloc(size + 1)
  let offset = 0
  while (offset < buffer.length) {
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
    if (bytesRead === 0) break
    offset += bytesRead
  }
  if (offset > FULL_MEDIA_LIMIT) {
    return info(hit, modifiedAt, '文件超过完整播放限制，请生成预览片段')
  }
  return {
    status: 'ok',
    data: {
      kind: 'media',
      hit,
      modifiedAt,
      mediaType,
      mime,
      data: toArrayBuffer(buffer.subarray(0, offset)),
      mode: 'full',
      clipSeconds: null,
    },
  }
}

async function readClip(
  filePath: string,
  hit: Hit,
  modifiedAt: string | null,
  mediaType: 'video' | 'audio',
  options: MediaReadOptions,
): Promise<ServiceResult<PreviewData>> {
  if (options.signal.aborted) return { status: 'cancelled' }
  const extension = mediaType === 'video' ? 'mp4' : 'mp3'
  let outputPath: string | undefined
  try {
    outputPath = path.join(options.tempDir(), `arke-preview-${randomUUID()}.${extension}`)
    const seconds = mediaType === 'video' ? VIDEO_CLIP_SECONDS : AUDIO_CLIP_SECONDS
    const args =
      mediaType === 'video'
        ? [
            '-nostdin',
            '-hide_banner',
            '-loglevel',
            'error',
            '-ss',
            '0',
            '-i',
            filePath,
            '-t',
            String(seconds),
            '-map',
            '0:v:0',
            '-map',
            '0:a:0?',
            '-vf',
            'scale=640:-2',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '28',
            '-c:a',
            'aac',
            '-b:a',
            '96k',
            '-movflags',
            '+faststart',
            '-y',
            outputPath,
          ]
        : [
            '-nostdin',
            '-hide_banner',
            '-loglevel',
            'error',
            '-ss',
            '0',
            '-i',
            filePath,
            '-t',
            String(seconds),
            '-map',
            '0:a:0',
            '-vn',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '96k',
            '-y',
            outputPath,
          ]

    const process = options.runFFmpeg(args)
    const onAbort = () => process.kill()
    options.signal.addEventListener('abort', onAbort, { once: true })
    try {
      await process
    } finally {
      options.signal.removeEventListener('abort', onAbort)
    }
    if (options.signal.aborted) return { status: 'cancelled' }
    const outputStat = await stat(outputPath)
    if (outputStat.size > CLIP_OUTPUT_LIMIT) {
      return info(hit, modifiedAt, '生成的预览片段超出限制，请使用外部播放器打开')
    }
    const buffer = await readFile(outputPath)
    return {
      status: 'ok',
      data: {
        kind: 'media',
        hit,
        modifiedAt,
        mediaType,
        mime: mediaType === 'video' ? 'video/mp4' : 'audio/mpeg',
        data: toArrayBuffer(buffer),
        mode: 'clip',
        clipSeconds: seconds,
      },
    }
  } catch {
    if (options.signal.aborted) return { status: 'cancelled' }
    return info(hit, modifiedAt, '无法生成预览片段，请检查 FFmpeg 是否可用或格式是否受支持')
  } finally {
    if (outputPath) await rm(outputPath, { force: true }).catch(() => undefined)
  }
}

export async function readMedia(
  handle: FileHandle,
  filePath: string,
  size: number,
  hit: Hit,
  modifiedAt: string | null,
  options: MediaReadOptions,
): Promise<ServiceResult<PreviewData>> {
  const mediaType = mediaTypeFor(filePath)
  if (!mediaType) return info(hit, modifiedAt, '暂不支持预览此音视频格式')
  if (size === 0) return info(hit, modifiedAt, '空文件无法预览')
  if (size <= FULL_MEDIA_LIMIT) {
    const mime = (mediaType === 'video' ? VIDEO_MIME : AUDIO_MIME)[
      path.win32.extname(filePath).slice(1).toLowerCase()
    ]
    return readFull(handle, size, hit, modifiedAt, mediaType, mime ?? `${mediaType}/*`)
  }
  return readClip(filePath, hit, modifiedAt, mediaType, options)
}
