import { spawn } from 'node:child_process'
import type { SpawnOptions } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { SearchRequest, StateRequest } from '../../shared/query'
import type {
  OpenedFoldersData,
  SearchData,
  ServiceResult,
  WindowSnapshot,
} from '../../shared/contracts'
import {
  decodeJson,
  parseSearchResponse,
  parseStateResponse,
  parseStateWindowsResponse,
} from './protocol'

export interface ArkeChild {
  stdin: Writable
  stdout: Readable
  kill(): boolean
  once(event: 'error', listener: (error: Error) => void): this
  once(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this
}

export type SpawnArke = (file: string, args: string[], options: SpawnOptions) => ArkeChild

interface PendingRequest {
  cancelled: boolean
  child: ArkeChild | null
}

export interface ArkeClientOptions {
  spawn?: SpawnArke
  timeoutMs?: number
  outputLimit?: number
}

type ResponseParser<T> = (value: unknown) => ServiceResult<T>
const defaultSpawn: SpawnArke = (file, args, options) =>
  spawn(file, args, options) as unknown as ArkeChild

export class ArkeClient {
  private readonly spawnArke: SpawnArke
  private readonly timeoutMs: number
  private readonly outputLimit: number
  private readonly pending = new Map<string, PendingRequest>()

  constructor(options: ArkeClientOptions = {}) {
    this.spawnArke = options.spawn ?? defaultSpawn
    this.timeoutMs = options.timeoutMs ?? 5_000
    this.outputLimit = options.outputLimit ?? 4 * 1024 * 1024
  }

  search(
    requestId: number,
    arkePath: string,
    request: SearchRequest,
  ): Promise<ServiceResult<SearchData>> {
    return this.request(requestId, arkePath, request, 'search', parseSearchResponse)
  }

  checkSearch(
    requestId: number,
    arkePath: string,
    request: SearchRequest,
  ): Promise<ServiceResult<SearchData>> {
    return this.request(requestId, arkePath, request, 'check', parseSearchResponse)
  }

  state(
    requestId: number,
    arkePath: string,
    request: StateRequest,
  ): Promise<ServiceResult<OpenedFoldersData>> {
    return this.request(requestId, arkePath, request, 'state', parseStateResponse)
  }

  windows(
    requestId: number,
    arkePath: string,
    request: StateRequest,
  ): Promise<ServiceResult<{ windows: WindowSnapshot[] }>> {
    return this.request(requestId, arkePath, request, 'state', parseStateWindowsResponse)
  }

  cancel(requestId: number): void {
    this.cancelKey(`search:${requestId}`)
  }

  cancelCheck(requestId: number): void {
    this.cancelKey(`check:${requestId}`)
  }

  cancelState(requestId: number): void {
    this.cancelKey(`state:${requestId}`)
  }

  cancelAll(): void {
    for (const entry of this.pending.values()) {
      entry.cancelled = true
      entry.child?.kill()
    }
  }

  private request<T>(
    requestId: number,
    arkePath: string,
    request: SearchRequest | StateRequest,
    namespace: string,
    parse: ResponseParser<T>,
  ): Promise<ServiceResult<T>> {
    if (!Number.isSafeInteger(requestId) || requestId <= 0) {
      return Promise.resolve({ status: 'error', code: 'invalid_query' })
    }
    const key = `${namespace}:${requestId}`
    const entry: PendingRequest = {
      cancelled: false,
      child: null,
    }
    this.pending.set(key, entry)
    // 每个请求使用独立子进程，不串行排队：快速输入时旧请求被取消并立即释放，
    // 避免被杀进程迟迟不退出导致整条队列卡住。
    return this.execute(entry, arkePath, request, parse)
      .catch((): ServiceResult<T> => ({ status: 'error', code: 'process' }))
      .finally(() => {
        this.pending.delete(key)
      })
  }

  private cancelKey(key: string): void {
    const entry = this.pending.get(key)
    if (!entry) return
    entry.cancelled = true
    entry.child?.kill()
  }

  private async execute<T>(
    entry: PendingRequest,
    arkePath: string,
    request: SearchRequest | StateRequest,
    parse: ResponseParser<T>,
  ): Promise<ServiceResult<T>> {
    if (entry.cancelled) return { status: 'cancelled' }

    let child: ArkeChild
    let timer: NodeJS.Timeout | undefined
    let finishCleanup: () => void = () => undefined
    const cleanup = new Promise<void>((resolveCleanup) => {
      finishCleanup = resolveCleanup
    })

    const result = await new Promise<ServiceResult<T>>((resolve) => {
      const chunks: Buffer[] = []
      let bytes = 0
      let settled = false

      const finish = (result: ServiceResult<T>) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        resolve(result)
      }

      const parseResponse = (data: unknown): ServiceResult<T> => {
        try {
          return parse(data)
        } catch {
          return { status: 'error', code: 'protocol' }
        }
      }

      const failProcess = () => {
        finish({ status: 'error', code: 'process' })
        try {
          child?.kill()
        } catch {
          // The close event still releases the serialized queue.
        }
      }

      try {
        child = this.spawnArke(arkePath, ['--api', '-'], {
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        })
        entry.child = child
      } catch {
        finish({ status: 'error', code: 'process' })
        finishCleanup()
        return
      }

      timer = setTimeout(() => {
        finish({ status: 'error', code: 'timeout' })
        try {
          child.kill()
        } catch {
          // The close event still releases the serialized queue.
        }
      }, this.timeoutMs)

      child.stdout.on('data', (chunk: Buffer | string) => {
        if (settled) return
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        bytes += buffer.length
        if (bytes > this.outputLimit) {
          finish({ status: 'error', code: 'output_limit' })
          try {
            child.kill()
          } catch {
            // The close event still releases the serialized queue.
          }
          return
        }
        chunks.push(buffer)
      })
      child.stdout.once('error', failProcess)
      child.stdin.on('error', failProcess)
      child.once('error', failProcess)
      child.once('close', (code, _signal) => {
        try {
          if (!settled) {
            if (entry.cancelled) {
              finish({ status: 'cancelled' })
            } else if (code === 0) {
              const decoded = decodeJson(Buffer.concat(chunks, bytes))
              const parsed = decoded.status === 'ok' ? parseResponse(decoded.data) : decoded
              finish(
                parsed.status === 'ok' ? parsed : ({ status: 'error', code: 'protocol' } as const),
              )
            } else if (code === 1) {
              const decoded = decodeJson(Buffer.concat(chunks, bytes))
              const parsed = decoded.status === 'ok' ? parseResponse(decoded.data) : decoded
              finish(
                parsed.status === 'ok' ? ({ status: 'error', code: 'protocol' } as const) : parsed,
              )
            } else {
              finish({ status: 'error', code: 'process' })
            }
          }
        } catch {
          finish({ status: 'error', code: 'protocol' })
        } finally {
          finishCleanup()
        }
      })

      try {
        child.stdin.end(JSON.stringify(request), 'utf8')
      } catch {
        failProcess()
      }
    })
    await cleanup
    return result
  }
}
