import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArkeClient } from '../bridge/arke/client'
import type { ArkeChild, SpawnArke } from '../bridge/arke/client'
import { createSearchRequest, createStateRequest } from '../shared/query'

class FakeChild extends EventEmitter implements ArkeChild {
  stdin = new PassThrough()
  stdout = new PassThrough()
  killed = false

  kill(): boolean {
    this.killed = true
    queueMicrotask(() => this.emit('close', null, 'SIGTERM'))
    return true
  }
}

const request = createSearchRequest('file:', 1)
let children: FakeChild[]
let inputs: Buffer[]
let spawnArke: ReturnType<typeof vi.fn<SpawnArke>>

beforeEach(() => {
  children = []
  inputs = []
  spawnArke = vi.fn<SpawnArke>(() => {
    const child = new FakeChild()
    child.stdin.on('data', (chunk: Buffer) => inputs.push(chunk))
    children.push(child)
    return child
  })
})

afterEach(() => {
  vi.useRealTimers()
})

async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

function respond(child: FakeChild, value: unknown, code = 0): void {
  child.stdout.write(Buffer.from(JSON.stringify(value)))
  child.emit('close', code, null)
}

describe('ArkeClient', () => {
  it('still settles and keeps serving after a malformed response crashes parsing', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const malformed = client.search(1, 'D:\\Apps\\arke.exe', request)
    await flush()
    respond(children[0]!, { v: 1, hits: 'not-an-array', more: false })
    expect(await malformed).toEqual({ status: 'error', code: 'protocol' })

    const next = client.search(2, 'D:\\Apps\\arke.exe', request)
    await flush()
    respond(children[1]!, { v: 1, hits: [], more: false, total: 0 })
    await expect(next).resolves.toEqual({
      status: 'ok',
      data: { hits: [], more: false, total: 0, legacyStats: false },
    })
  })

  it('uses fixed arguments, closes stdin, and accepts chunked UTF-8 output', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const resultPromise = client.search(1, 'D:\\Apps\\arke.exe', request)
    await flush()
    const child = children[0]!

    expect(spawnArke).toHaveBeenCalledWith('D:\\Apps\\arke.exe', ['--api', '-'], {
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    expect(child.stdin.writableEnded).toBe(true)
    expect(JSON.parse(Buffer.concat(inputs).toString('utf8'))).toEqual(request)

    const bytes = Buffer.from(
      JSON.stringify({
        v: 1,
        hits: [{ path: 'D:\\资料\\报告.pdf', is_dir: false, size: 1 }],
        more: false,
        total: 1,
      }),
    )
    const split = bytes.indexOf(Buffer.from('报')) + 1
    child.stdout.write(bytes.subarray(0, split))
    child.stdout.write(bytes.subarray(split))
    child.emit('close', 0, null)

    await expect(resultPromise).resolves.toEqual({
      status: 'ok',
      data: {
        hits: [{ path: 'D:\\资料\\报告.pdf', isDir: false, size: 1 }],
        more: false,
        total: 1,
        legacyStats: false,
      },
    })
  })

  it('requests opened folders without selection payloads', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const request = createStateRequest()
    const resultPromise = client.state(7, 'D:\\Apps\\arke.exe', request)
    await flush()
    const child = children[0]!

    expect(JSON.parse(Buffer.concat(inputs).toString('utf8'))).toEqual(request)
    respond(child, {
      v: 1,
      windows: [
        {
          hwnd: '0x1',
          active: true,
          tabs: [
            {
              active: true,
              panes: [{ active: true, location: { kind: 'folder', path: 'D:\\资料' } }],
            },
          ],
        },
      ],
    })

    await expect(resultPromise).resolves.toEqual({
      status: 'ok',
      data: { folders: [{ path: 'D:\\资料', active: true }] },
    })
  })

  it('maps error exits and rejects success/error shape conflicts', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const first = client.search(1, 'arke.exe', request)
    await flush()
    respond(children[0]!, { v: 1, error: { code: 'unavailable', message: 'x' } }, 1)
    await expect(first).resolves.toEqual({
      status: 'error',
      code: 'unavailable',
    })

    const second = client.search(2, 'arke.exe', request)
    await flush()
    respond(children[1]!, { v: 1, error: { code: 'unavailable', message: 'x' } }, 0)
    await expect(second).resolves.toEqual({
      status: 'error',
      code: 'protocol',
    })
  })

  it('times out once and releases the next request', async () => {
    vi.useFakeTimers()
    const client = new ArkeClient({ spawn: spawnArke, timeoutMs: 10 })
    const first = client.search(1, 'arke.exe', request)
    await flush()
    await vi.advanceTimersByTimeAsync(10)
    await expect(first).resolves.toEqual({ status: 'error', code: 'timeout' })
    expect(children[0]!.killed).toBe(true)

    const second = client.search(2, 'arke.exe', request)
    await flush()
    expect(spawnArke).toHaveBeenCalledTimes(2)
    respond(children[1]!, { v: 1, hits: [], more: false, total: null })
    await expect(second).resolves.toEqual({
      status: 'ok',
      data: { hits: [], more: false, total: null, legacyStats: false },
    })
  })

  it('enforces the output limit', async () => {
    const client = new ArkeClient({ spawn: spawnArke, outputLimit: 4 })
    const result = client.search(1, 'arke.exe', request)
    await flush()
    children[0]!.stdout.write(Buffer.from('12345'))
    await expect(result).resolves.toEqual({
      status: 'error',
      code: 'output_limit',
    })
  })

  it('runs requests in parallel and cancels only the matching request', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const first = client.search(1, 'arke.exe', request)
    const second = client.search(2, 'arke.exe', request)
    await flush()
    expect(spawnArke).toHaveBeenCalledTimes(2)

    client.cancel(1)
    await expect(first).resolves.toEqual({ status: 'cancelled' })
    client.cancel(1)
    expect(children[1]!.killed).toBe(false)
    respond(children[1]!, { v: 1, hits: [], more: false, total: null })
    await expect(second).resolves.toEqual({
      status: 'ok',
      data: { hits: [], more: false, total: null, legacyStats: false },
    })
  })

  it('reports abnormal process exits', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const result = client.search(1, 'arke.exe', request)
    await flush()
    children[0]!.emit('close', 2, null)
    await expect(result).resolves.toEqual({ status: 'error', code: 'process' })
  })

  it('settles spawn errors once', async () => {
    const client = new ArkeClient({ spawn: spawnArke })
    const result = client.search(1, 'arke.exe', request)
    await flush()
    children[0]!.emit('error', new Error('spawn failed'))
    children[0]!.emit('close', -2, null)
    await expect(result).resolves.toEqual({ status: 'error', code: 'process' })
  })
})
