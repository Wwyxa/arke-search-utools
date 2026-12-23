import { spawn } from 'node:child_process'
import path from 'node:path'
import type { ArchiveEntry, Hit, PreviewData, ServiceResult } from '../../shared/contracts'

const ARCHIVE_EXTENSIONS = new Set(['zip', 'tar', 'tgz', 'gz', 'bz2', 'xz', '7z', 'rar'])
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
const MAX_ENTRIES = 5000
const TAR = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\tar.exe`

export function archiveFormatFor(filePath: string): string | null {
  const extension = path.win32.extname(filePath).slice(1).toLowerCase()
  return ARCHIVE_EXTENSIONS.has(extension) ? extension : null
}

export function parseArchiveListing(output: string): {
  entries: ArchiveEntry[]
  truncated: boolean
} {
  const entries: ArchiveEntry[] = []
  let truncated = false
  for (const rawLine of output.split(/\r?\n/)) {
    const line = Array.from(rawLine)
      .filter((character) => {
        const code = character.charCodeAt(0)
        return code >= 32 && code !== 127
      })
      .join('')
      .trim()
    if (!line) continue
    const normalized = line.replace(/\\/g, '/').replace(/^\.\//, '')
    if (!normalized) continue
    if (entries.length < MAX_ENTRIES) {
      entries.push({ path: normalized, isDir: normalized.endsWith('/') })
    } else {
      truncated = true
    }
  }
  return { entries, truncated }
}

function info(hit: Hit, modifiedAt: string | null, reason: string): ServiceResult<PreviewData> {
  return { status: 'ok', data: { kind: 'info', hit, modifiedAt, reason } }
}

export async function listArchive(
  filePath: string,
  hit: Hit,
  modifiedAt: string | null,
  signal: AbortSignal,
): Promise<ServiceResult<PreviewData>> {
  const format = archiveFormatFor(filePath)
  if (!format) return info(hit, modifiedAt, '暂不支持预览此压缩包格式')
  if (signal.aborted) return { status: 'cancelled' }

  const result = await new Promise<{ code: number | null; output: Buffer }>((resolve) => {
    let child: ReturnType<typeof spawn>
    let settled = false
    let bytes = 0
    const chunks: Buffer[] = []
    const finish = (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve({ code, output: Buffer.concat(chunks, bytes) })
    }
    const onAbort = () => {
      finish(null)
      try {
        child.kill()
      } catch {
        // A failed archive probe only disables content preview.
      }
    }
    const timer = setTimeout(onAbort, 5000)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      child = spawn(TAR, ['-tf', filePath], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      finish(null)
      return
    }
    const stdout = child.stdout
    if (!stdout) {
      finish(null)
      return
    }
    stdout.on('data', (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > MAX_OUTPUT_BYTES) {
        onAbort()
        return
      }
      chunks.push(buffer)
    })
    child.once('error', () => finish(null))
    child.once('close', (code) => finish(code))
  })

  if (signal.aborted) return { status: 'cancelled' }
  if (result.code !== 0) {
    return info(hit, modifiedAt, '无法读取压缩包目录，格式可能不受支持或压缩包需要密码')
  }
  const listing = parseArchiveListing(result.output.toString('utf8'))
  return {
    status: 'ok',
    data: {
      kind: 'archive',
      hit,
      modifiedAt,
      format,
      entries: listing.entries,
      truncated: listing.truncated,
    },
  }
}
