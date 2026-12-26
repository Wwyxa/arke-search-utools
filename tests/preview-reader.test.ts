import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Hit, PreviewData, ServiceResult } from '../shared/contracts'
import { PreviewReader, type SharpFactory, type SharpInstance } from '../bridge/preview/reader'
import {
  isLocalWindowsPath,
  isSafeFileAttributes,
  parseAttribOutput,
} from '../bridge/preview/attributes'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  )
})

async function fixture(name: string, bytes: Buffer | string) {
  const directory = await mkdtemp(path.join(tmpdir(), 'arke-preview-'))
  directories.push(directory)
  const filePath = path.join(directory, name)
  await writeFile(filePath, bytes)
  return filePath
}

function hit(filePath: string): Hit {
  return { path: filePath, isDir: false, size: null }
}

function imageSharp() {
  const chain: SharpInstance = {
    rotate: vi.fn(() => chain),
    resize: vi.fn(() => chain),
    png: vi.fn(() => chain),
    toBuffer: vi.fn(async () => Buffer.from([137, 80, 78, 71])),
  }
  const sharp = vi.fn<SharpFactory>(() => chain)
  return { sharp, chain }
}

function reader(sharp = imageSharp().sharp) {
  return new PreviewReader({
    sharp,
    readAttributes: async () => ({ attributes: 0x20, driveType: 'Fixed' }),
  })
}

function data(result: ServiceResult<PreviewData>): PreviewData {
  expect(result.status).toBe('ok')
  if (result.status !== 'ok') throw new Error('expected preview data')
  return result.data
}

describe('PreviewReader', () => {
  it('rejects non-local paths and unsafe file attributes', () => {
    expect(isLocalWindowsPath('D:\\a.txt')).toBe(true)
    expect(isLocalWindowsPath('\\\\server\\share\\a.txt')).toBe(false)
    expect(isLocalWindowsPath('\\\\?\\D:\\a.txt')).toBe(false)
    expect(isSafeFileAttributes({ attributes: 0x1000, driveType: 'Fixed' })).toBe(false)
    expect(isSafeFileAttributes({ attributes: 0x100000, driveType: 'Fixed' })).toBe(false)
    expect(isSafeFileAttributes({ attributes: 0x20, driveType: 'Network' })).toBe(false)
    expect(isSafeFileAttributes({ attributes: 0x20, driveType: 'Fixed' })).toBe(true)
  })

  it('parses attrib output without depending on the file path', () => {
    expect(parseAttribOutput(`A                    D:\\a.txt\r\n`)).toBe(0x20)
    expect(parseAttribOutput(`A  O                 D:\\cloud.txt\r\n`)).toBe(0x1020)
    expect(parseAttribOutput(`A  U                 D:\\cloud.txt\r\n`)).toBe(0x100020)
    expect(parseAttribOutput('not an attrib result')).toBeNull()
  })

  it('reads UTF-8 text and removes the BOM', async () => {
    const filePath = await fixture(
      '说明.txt',
      Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('你好\nworld')]),
    )
    const previews = reader()
    previews.setHits(1, [hit(filePath)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({
      kind: 'text',
      text: '你好\nworld',
      truncated: false,
    })
  })

  it('truncates at 64 KiB without splitting a UTF-8 character', async () => {
    const filePath = await fixture(
      'large.txt',
      Buffer.concat([Buffer.alloc(64 * 1024 - 1, 0x61), Buffer.from('中')]),
    )
    const previews = reader()
    previews.setHits(1, [hit(filePath)])
    const result = data(await previews.preview(1, 1, 0))
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.text).toHaveLength(64 * 1024 - 1)
    expect(result.text.endsWith('a')).toBe(true)
    expect(result.truncated).toBe(true)
  })

  it('falls back to information for invalid UTF-8 and binary content', async () => {
    const invalid = await fixture('invalid.txt', Buffer.from([0xff, 0xfe, 0x41]))
    const binary = await fixture('binary.txt', Buffer.from([0x41, 0x00, 0x42]))
    const previews = reader()
    previews.setHits(1, [hit(invalid), hit(binary)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({ kind: 'info' })
    expect(data(await previews.preview(2, 1, 1))).toMatchObject({ kind: 'info' })
  })

  it('returns Markdown source and truncation state for rendering', async () => {
    const source = Buffer.concat([Buffer.from('# 标题\n\n正文'), Buffer.alloc(64 * 1024, 0x61)])
    const filePath = await fixture('readme.md', source)
    const previews = reader()
    previews.setHits(1, [hit(filePath)])
    const result = data(await previews.preview(1, 1, 0))
    expect(result).toMatchObject({ kind: 'markdown', truncated: true })
    if (result.kind === 'markdown') expect(result.text.startsWith('# 标题\n\n正文')).toBe(true)
  })

  it('reads PDF bytes for browser rendering without invoking Sharp', async () => {
    const bytes = Buffer.from('%PDF-1.7\n%test')
    const filePath = await fixture('document.pdf', bytes)
    const { sharp, chain } = imageSharp()
    const previews = reader(sharp)
    previews.setHits(1, [hit(filePath)])
    const result = data(await previews.preview(1, 1, 0))
    expect(result.kind).toBe('pdf')
    if (result.kind === 'pdf') expect(Buffer.from(result.data)).toEqual(bytes)
    expect(sharp).not.toHaveBeenCalled()
    expect(chain.resize).not.toHaveBeenCalled()
  })

  it('does not read oversized or invalid PDFs', async () => {
    const oversized = await fixture('large.pdf', '')
    await truncate(oversized, 32 * 1024 * 1024 + 1)
    const invalid = await fixture('invalid.pdf', 'not a pdf')
    const { sharp } = imageSharp()
    const previews = reader(sharp)
    previews.setHits(1, [hit(oversized), hit(invalid)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({ kind: 'info' })
    expect(data(await previews.preview(2, 1, 1))).toMatchObject({ kind: 'pdf' })
    expect(sharp).not.toHaveBeenCalled()
  })

  it('previews TypeScript source as text instead of MPEG-TS video', async () => {
    const filePath = await fixture('example.TS', 'interface User { name: string }\n')
    const previews = reader()
    previews.setHits(1, [hit(filePath)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({
      kind: 'text',
      text: 'interface User { name: string }\n',
      truncated: false,
    })
  })

  it('keeps playing .ts files that contain an MPEG-TS signature', async () => {
    const bytes = Buffer.alloc(377)
    bytes[0] = 0x47
    bytes[188] = 0x47
    const filePath = await fixture('video.ts', bytes)
    const runFFmpeg = vi.fn(() => {
      throw new Error('not used')
    })
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: async () => ({ attributes: 0x20, driveType: 'Fixed' }),
      tempDir: () => path.dirname(filePath),
      runFFmpeg,
    })
    previews.setHits(1, [hit(filePath)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({
      kind: 'media',
      mediaType: 'video',
      mime: 'video/mp2t',
      mode: 'full',
    })
    expect(runFFmpeg).not.toHaveBeenCalled()
  })

  it('checks Ogg and WebM signatures before treating ambiguous extensions as media', async () => {
    const ogg = await fixture('audio.ogg', Buffer.from([0x4f, 0x67, 0x67, 0x53]))
    const webm = await fixture('video.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    const fakeOgg = await fixture('not-media.ogg', 'plain text')
    const fakeWebm = await fixture('not-media.webm', 'plain text')
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: async () => ({ attributes: 0x20, driveType: 'Fixed' }),
      tempDir: () => tmpdir(),
      runFFmpeg: () => {
        throw new Error('not used')
      },
    })
    previews.setHits(1, [hit(ogg), hit(webm), hit(fakeOgg), hit(fakeWebm)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({
      kind: 'media',
      mediaType: 'audio',
      mime: 'audio/ogg',
    })
    expect(data(await previews.preview(2, 1, 1))).toMatchObject({
      kind: 'media',
      mediaType: 'video',
      mime: 'video/webm',
    })
    expect(data(await previews.preview(3, 1, 2))).toMatchObject({ kind: 'info' })
    expect(data(await previews.preview(4, 1, 3))).toMatchObject({ kind: 'info' })
  })

  it('previews additional source and configuration files as text', async () => {
    const cases = [
      ['component.astro', '<h1>Hello</h1>'],
      ['main.cc', 'int main() {}'],
      ['settings.psm1', 'param($Name)'],
      ['terraform.tf', 'resource "null_resource" "demo" {}'],
      ['.env.local', 'MODE=development'],
      ['CMakeLists.txt', 'cmake_minimum_required(VERSION 3.20)'],
    ] as const
    const paths = await Promise.all(cases.map(([name, text]) => fixture(name, text)))
    const previews = reader()
    previews.setHits(1, paths.map(hit))
    for (const [index, [, text]] of cases.entries()) {
      expect(data(await previews.preview(index + 1, 1, index))).toMatchObject({
        kind: 'text',
        text,
      })
    }
  })

  it('gets the temp directory only once across consecutive large media previews', async () => {
    const paths = await Promise.all([fixture('first.mp4', ''), fixture('second.mp4', '')])
    await Promise.all(paths.map((filePath) => truncate(filePath, 128 * 1024 * 1024 + 1)))
    const directory = await mkdtemp(path.join(tmpdir(), 'arke-preview-'))
    directories.push(directory)
    const tempDir = vi.fn(() => directory)
    const runFFmpeg = vi.fn((args: string[]) =>
      Object.assign(writeFile(args.at(-1)!, 'clip'), { kill: vi.fn(), quit: vi.fn() }),
    )
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: async () => ({ attributes: 0x20, driveType: 'Fixed' }),
      tempDir,
      runFFmpeg,
    })
    previews.setHits(1, paths.map(hit))
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({ kind: 'media', mode: 'clip' })
    expect(data(await previews.preview(2, 1, 1))).toMatchObject({ kind: 'media', mode: 'clip' })
    expect(tempDir).toHaveBeenCalledTimes(1)
  })

  it('keeps the file handle open until small media has been read', async () => {
    const filePath = await fixture('clip.mp4', Buffer.from('small video'))
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: async () => ({ attributes: 0x20, driveType: 'Fixed' }),
      tempDir: () => path.dirname(filePath),
      runFFmpeg: () => {
        throw new Error('not used')
      },
    })
    previews.setHits(1, [hit(filePath)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({
      kind: 'media',
      mode: 'full',
      mediaType: 'video',
    })
  })

  it('creates a bounded PNG thumbnail with Sharp', async () => {
    const filePath = await fixture('image.png', Buffer.from([137, 80, 78, 71]))
    const { sharp, chain } = imageSharp()
    const previews = reader(sharp)
    previews.setHits(1, [hit(filePath)])
    const result = data(await previews.preview(1, 1, 0))
    expect(result.kind).toBe('image')
    if (result.kind === 'image') expect(new Uint8Array(result.data)[0]).toBe(137)
    expect(sharp).toHaveBeenCalledWith(expect.any(Uint8Array), {
      limitInputPixels: 24_000_000,
      failOn: 'error',
    })
    expect(chain.resize).toHaveBeenCalledWith({
      width: 1024,
      height: 1024,
      fit: 'inside',
      withoutEnlargement: true,
    })
  })

  it('does not read oversized images or cloud placeholders', async () => {
    const oversized = await fixture('large.png', '')
    await truncate(oversized, 16 * 1024 * 1024 + 1)
    const cloud = await fixture('cloud.png', Buffer.from([137, 80, 78, 71]))
    const { sharp } = imageSharp()
    const previews = new PreviewReader({
      sharp,
      readAttributes: async (filePath) =>
        filePath === cloud
          ? { attributes: 0x1000, driveType: 'Fixed' }
          : { attributes: 0x20, driveType: 'Fixed' },
    })
    previews.setHits(1, [hit(oversized), hit(cloud)])
    expect(data(await previews.preview(1, 1, 0))).toMatchObject({ kind: 'info' })
    expect(data(await previews.preview(2, 1, 1))).toMatchObject({ kind: 'info' })
    expect(sharp).not.toHaveBeenCalled()
  })

  it('preserves preview indexes within a batch and rejects stale or invalid requests', async () => {
    const filePath = await fixture('a.txt', 'hello')
    const previews = reader()
    previews.setHits(1, [hit(filePath)])
    expect(await previews.preview(1, 2, 0)).toEqual({ status: 'error', code: 'invalid_query' })
    expect(await previews.preview(1, 1, 1)).toEqual({ status: 'error', code: 'invalid_query' })
    const next = await fixture('b.txt', 'world')
    previews.setHits(1, [hit(next)])
    expect(data(await previews.preview(2, 1, 0)).hit.path).toBe(filePath)
    expect(data(await previews.preview(3, 1, 1)).hit.path).toBe(next)
    previews.invalidate()
    expect(await previews.preview(1, 1, 0)).toEqual({ status: 'error', code: 'invalid_query' })
  })

  it('discards a cancelled read even when it finishes later', async () => {
    const filePath = await fixture('a.txt', 'hello')
    let release!: (value: { attributes: number; driveType: string }) => void
    let probeSignal: AbortSignal | undefined
    let markStarted!: () => void
    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    const attributes = new Promise<{ attributes: number; driveType: string }>((resolve) => {
      release = resolve
    })
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: (_filePath, signal) => {
        probeSignal = signal
        markStarted()
        return attributes
      },
    })
    previews.setHits(1, [hit(filePath)])
    const pending = previews.preview(1, 1, 0)
    await started
    previews.cancel(1)
    expect(probeSignal?.aborted).toBe(true)
    release({ attributes: 0x20, driveType: 'Fixed' })
    expect(await pending).toEqual({ status: 'cancelled' })
  })

  it('returns a timeout without waiting for an uninterruptible read', async () => {
    const filePath = await fixture('a.txt', 'hello')
    const previews = new PreviewReader({
      sharp: imageSharp().sharp,
      readAttributes: () => new Promise(() => undefined),
      timeoutMs: 5,
    })
    previews.setHits(1, [hit(filePath)])
    expect(await previews.preview(1, 1, 0)).toEqual({ status: 'error', code: 'timeout' })
  })
})
