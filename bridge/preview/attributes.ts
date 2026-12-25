import { spawn } from 'node:child_process'

export interface FileAttributes {
  attributes: number
  driveType: string
}

const ARCHIVE = 0x20
const READ_ONLY = 0x1
const SYSTEM = 0x4
const HIDDEN = 0x2
const NOT_CONTENT_INDEXED = 0x400
const OFFLINE = 0x1000
const PINNED = 0x80000
const UNPINNED = 0x100000
const NO_SCRUB = 0x400000
const INTEGRITY = 0x8000
const SMR_BLOB = 0x20000
const ATTRIBUTE_FLAGS: Record<string, number> = {
  A: ARCHIVE,
  R: READ_ONLY,
  S: SYSTEM,
  H: HIDDEN,
  I: NOT_CONTENT_INDEXED,
  O: OFFLINE,
  P: PINNED,
  U: UNPINNED,
  X: NO_SCRUB,
  V: INTEGRITY,
  B: SMR_BLOB,
}
const UNSAFE_ATTRIBUTES = OFFLINE | UNPINNED
const ATTRIB = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\attrib.exe`
const NET = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\net.exe`
const driveTypes = new Map<string, string>()
const driveNetwork = new Set<string>()

interface CommandResult {
  code: number | null
  stdout: Buffer
}

export function isLocalWindowsPath(filePath: string): boolean {
  return /^[a-z]:\\/i.test(filePath)
}

export function isSafeFileAttributes(value: FileAttributes | null): value is FileAttributes {
  return (
    value !== null && value.driveType === 'Fixed' && (value.attributes & UNSAFE_ATTRIBUTES) === 0
  )
}

export function parseAttribOutput(output: Buffer | string): number | null {
  const text = typeof output === 'string' ? output : output.toString('latin1')
  if (!/^[A-Z\s]{21}[A-Za-z]:\\/.test(text)) return null
  let attributes = 0
  for (const flag of text.slice(0, 21).replace(/\s/g, '')) {
    attributes |= ATTRIBUTE_FLAGS[flag] ?? 0
  }
  return attributes
}

function runCommand(
  file: string,
  args: string[],
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<CommandResult> {
  if (signal?.aborted) return Promise.resolve({ code: null, stdout: Buffer.alloc(0) })
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    let settled = false
    const chunks: Buffer[] = []
    let bytes = 0
    const finish = (code: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ code, stdout: Buffer.concat(chunks, bytes) })
    }
    const onAbort = () => {
      finish(null)
      try {
        child.kill()
      } catch {
        // A failed metadata probe only disables content preview.
      }
    }
    const timer = setTimeout(onAbort, timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      child = spawn(file, args, {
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
      if (bytes > 8192) {
        onAbort()
        return
      }
      chunks.push(buffer)
    })
    child.once('error', () => finish(null))
    child.once('close', (code) => finish(code))
  })
}

async function readDriveType(drive: string, signal?: AbortSignal): Promise<string | null> {
  // `drive` already includes the trailing colon (for example "D:").
  if (driveNetwork.has(drive)) return 'Network'
  // Only network mappings are cached: a local or removable drive can be remapped mid-session,
  // and re-probing keeps the preview honest about whether content is safe to read.
  const cached = driveTypes.get(drive)
  if (cached === 'Network') return 'Network'
  const result = await runCommand(NET, ['use', drive], signal, 800)
  if (result.code === 0) {
    driveTypes.set(drive, 'Network')
    driveNetwork.add(drive)
    return 'Network'
  }
  if (result.code === 2) return 'Fixed'
  return null
}

export async function readFileAttributes(
  filePath: string,
  signal?: AbortSignal,
): Promise<FileAttributes | null> {
  const drive = filePath.slice(0, 2).toUpperCase()
  const [attributes, driveType] = await Promise.all([
    runCommand(ATTRIB, [filePath], signal, 800),
    readDriveType(drive, signal),
  ])
  if (attributes.code !== 0) return null
  const parsed = parseAttribOutput(attributes.stdout)
  if (parsed === null || driveType === null) return null
  return { attributes: parsed, driveType }
}
