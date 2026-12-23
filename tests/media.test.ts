import { existsSync } from 'node:fs'
import { mkdtemp, open, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Hit, PreviewData, ServiceResult } from '../shared/contracts'
import {
  AUDIO_CLIP_SECONDS,
  FULL_MEDIA_LIMIT,
  readMedia,
  VIDEO_CLIP_SECONDS,
} from '../bridge/preview/media'
import type { FFmpegProcess } from '../bridge/preview/media'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  )
})

async function fixture(name: string, bytes: Buffer | string = 'media') {
  const directory = await mkdtemp(path.join(tmpdir(), 'arke-media-'))
  directories.push(directory)
  const filePath = path.join(directory, name)
  await writeFile(filePath, bytes)
  return { directory, filePath }
}

function hit(filePath: string): Hit {
  return { path: filePath, isDir: false, size: null }
}

function processFor(run: () => void): FFmpegProcess {
  return Object.assign(Promise.resolve().then(run), {
    kill: vi.fn(),
    quit: vi.fn(),
  })
}

function data(result: ServiceResult<PreviewData>): PreviewData {
  expect(result.status).toBe('ok')
  if (result.status !== 'ok') throw new Error('expected preview data')
  return result.data
}

describe('readMedia', () => {
  it('reads small media into memory without invoking FFmpeg', async () => {
    const { directory, filePath } = await fixture('small.mp4', Buffer.from('small video'))
    const handle = await open(filePath, 'r')
    const runFFmpeg = vi.fn<() => FFmpegProcess>()
    const tempDir = vi.fn(() => directory)
    try {
      const result = data(
        await readMedia(handle, filePath, 11, hit(filePath), '2026-12-17T00:00:00.000Z', {
          tempDir,
          runFFmpeg,
          signal: new AbortController().signal,
        }),
      )
      expect(result).toMatchObject({
        kind: 'media',
        mediaType: 'video',
        mime: 'video/mp4',
        mode: 'full',
        clipSeconds: null,
      })
      expect(runFFmpeg).not.toHaveBeenCalled()
      expect(tempDir).not.toHaveBeenCalled()
    } finally {
      await handle.close()
    }
  })

  it('generates a short video clip for large files and deletes the temp output', async () => {
    const { directory, filePath } = await fixture('large.mkv')
    await truncate(filePath, FULL_MEDIA_LIMIT + 1)
    const handle = await open(filePath, 'r')
    let outputPath = ''
    const runFFmpeg = vi.fn((args: string[]) => {
      outputPath = args.at(-1)!
      return processFor(async () => {
        await writeFile(outputPath, Buffer.from('clip'))
      })
    })
    try {
      const result = data(
        await readMedia(handle, filePath, FULL_MEDIA_LIMIT + 1, hit(filePath), null, {
          tempDir: () => directory,
          runFFmpeg,
          signal: new AbortController().signal,
        }),
      )
      expect(result).toMatchObject({
        kind: 'media',
        mediaType: 'video',
        mime: 'video/mp4',
        mode: 'clip',
        clipSeconds: VIDEO_CLIP_SECONDS,
      })
      const args = runFFmpeg.mock.calls[0]![0]
      expect(args).toContain('libx264')
      expect(args).toContain('scale=640:-2')
      expect(args[args.indexOf('-t') + 1]).toBe('15')
      expect(existsSync(outputPath)).toBe(false)
    } finally {
      await handle.close()
    }
  })

  it('generates a short audio clip with audio-only FFmpeg arguments', async () => {
    const { directory, filePath } = await fixture('large.flac')
    await truncate(filePath, FULL_MEDIA_LIMIT + 1)
    const handle = await open(filePath, 'r')
    const runFFmpeg = vi.fn((args: string[]) => {
      const outputPath = args.at(-1)!
      return processFor(async () => {
        await writeFile(outputPath, Buffer.from('audio clip'))
      })
    })
    try {
      const result = data(
        await readMedia(handle, filePath, FULL_MEDIA_LIMIT + 1, hit(filePath), null, {
          tempDir: () => directory,
          runFFmpeg,
          signal: new AbortController().signal,
        }),
      )
      expect(result).toMatchObject({
        kind: 'media',
        mediaType: 'audio',
        mime: 'audio/mpeg',
        mode: 'clip',
        clipSeconds: AUDIO_CLIP_SECONDS,
      })
      const args = runFFmpeg.mock.calls[0]![0]
      expect(args).toContain('libmp3lame')
      expect(args).toContain('-vn')
      expect(args[args.indexOf('-t') + 1]).toBe('30')
    } finally {
      await handle.close()
    }
  })

  it('rejects oversized generated clips and still removes the temp file', async () => {
    const { directory, filePath } = await fixture('large.mp4')
    await truncate(filePath, FULL_MEDIA_LIMIT + 1)
    const handle = await open(filePath, 'r')
    let outputPath = ''
    const runFFmpeg = vi.fn((args: string[]) => {
      outputPath = args.at(-1)!
      return processFor(async () => {
        await writeFile(outputPath, '')
        await truncate(outputPath, 16 * 1024 * 1024 + 1)
      })
    })
    try {
      const result = data(
        await readMedia(handle, filePath, FULL_MEDIA_LIMIT + 1, hit(filePath), null, {
          tempDir: () => directory,
          runFFmpeg,
          signal: new AbortController().signal,
        }),
      )
      expect(result).toMatchObject({ kind: 'info' })
      expect(existsSync(outputPath)).toBe(false)
    } finally {
      await handle.close()
    }
  })

  it('reports temp directory failures as clip generation failures', async () => {
    const { filePath } = await fixture('large.mp4')
    await truncate(filePath, FULL_MEDIA_LIMIT + 1)
    const handle = await open(filePath, 'r')
    const runFFmpeg = vi.fn<() => FFmpegProcess>()
    try {
      const result = data(
        await readMedia(handle, filePath, FULL_MEDIA_LIMIT + 1, hit(filePath), null, {
          tempDir: () => {
            throw new Error('temp directory unavailable')
          },
          runFFmpeg,
          signal: new AbortController().signal,
        }),
      )
      expect(result).toMatchObject({ kind: 'info' })
      if (result.kind === 'info') {
        expect(result.reason).toContain('无法生成预览片段')
      }
      expect(runFFmpeg).not.toHaveBeenCalled()
    } finally {
      await handle.close()
    }
  })

  it('kills FFmpeg and removes partial output when cancelled', async () => {
    const { directory, filePath } = await fixture('large.mp4')
    await truncate(filePath, FULL_MEDIA_LIMIT + 1)
    const handle = await open(filePath, 'r')
    const controller = new AbortController()
    let outputPath = ''
    let rejectProcess!: (error: Error) => void
    const pending = new Promise<void>((_resolve, reject) => {
      rejectProcess = reject
    })
    const kill = vi.fn(() => rejectProcess(new Error('killed')))
    const runFFmpeg = vi.fn((args: string[]) => {
      outputPath = args.at(-1)!
      return Object.assign(pending, { kill, quit: vi.fn() })
    })
    try {
      const resultPromise = readMedia(handle, filePath, FULL_MEDIA_LIMIT + 1, hit(filePath), null, {
        tempDir: () => directory,
        runFFmpeg,
        signal: controller.signal,
      })
      await Promise.resolve()
      controller.abort()
      const result = await resultPromise
      expect(kill).toHaveBeenCalledTimes(1)
      expect(result).toEqual({ status: 'cancelled' })
      expect(existsSync(outputPath)).toBe(false)
    } finally {
      await handle.close()
    }
  })
})
