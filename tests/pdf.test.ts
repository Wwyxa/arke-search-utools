import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { openPdf } from '../src/preview/pdf'

vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs', () => ({}))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  AnnotationMode: { DISABLE: 0 },
  getDocument: vi.fn(),
}))

function canvas() {
  const context = {}
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    context,
  }
}

function documentMock(width = 612, height = 792) {
  const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      width: width * scale,
      height: height * scale,
    })),
    render,
    cleanup: vi.fn(),
  }
  const pdf = {
    numPages: 3,
    getPage: vi.fn(async (_page: number) => page),
    destroy: vi.fn(async () => undefined),
  }
  const task = { promise: Promise.resolve(pdf), destroy: vi.fn(async () => undefined) }
  vi.mocked(getDocument).mockReturnValue(task as unknown as ReturnType<typeof getDocument>)
  return { task, pdf, page, render }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('openPdf', () => {
  it('renders any page at a bounded size with scripting and annotations disabled', async () => {
    const { page, pdf, render, task } = documentMock()
    const target = canvas()
    const session = await openPdf(new ArrayBuffer(8))
    await session.render(2, target)
    expect(getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.any(Uint8Array),
        isEvalSupported: false,
        isOffscreenCanvasSupported: false,
        useWasm: false,
        enableXfa: false,
        maxImageSize: 24_000_000,
        stopAtErrors: true,
      }),
    )
    expect(session.pageCount).toBe(3)
    expect(pdf.getPage).toHaveBeenCalledWith(2)
    expect(page.getViewport).toHaveBeenCalledWith({ scale: 1 })
    expect(target.width).toBe(791)
    expect(target.height).toBe(1024)
    expect(render).toHaveBeenCalledWith(
      expect.objectContaining({ canvas: target, canvasContext: target.context }),
    )
    expect(page.cleanup).toHaveBeenCalledTimes(1)
    expect(task.destroy).not.toHaveBeenCalled()
    await session.destroy()
    expect(task.destroy).toHaveBeenCalledTimes(1)
  })

  it('reuses the parsed document when turning pages', async () => {
    const { pdf } = documentMock()
    const session = await openPdf(new ArrayBuffer(8))
    await session.render(1, canvas())
    await session.render(2, canvas())
    await session.render(3, canvas())
    expect(getDocument).toHaveBeenCalledTimes(1)
    expect(pdf.getPage.mock.calls.map(([page]) => page)).toEqual([1, 2, 3])
    await session.destroy()
  })

  it('caps the longest edge at 1024 pixels without enlarging', async () => {
    documentMock(4000, 2000)
    const session = await openPdf(new ArrayBuffer(8))
    const target = canvas()
    await session.render(1, target)
    expect(target.width).toBe(1024)
    expect(target.height).toBe(512)
    await session.destroy()
  })

  it('rejects invalid page numbers without touching the document', async () => {
    const { pdf } = documentMock()
    const session = await openPdf(new ArrayBuffer(8))
    await expect(session.render(0, canvas())).rejects.toThrow('Invalid PDF page number')
    await expect(session.render(4, canvas())).rejects.toThrow('Invalid PDF page number')
    expect(pdf.getPage).not.toHaveBeenCalled()
    await session.destroy()
  })

  it('destroys the loading task when opening fails', async () => {
    const task = {
      promise: Promise.reject(Object.assign(new Error('invalid'), { name: 'InvalidPDFException' })),
      destroy: vi.fn(async () => undefined),
    }
    vi.mocked(getDocument).mockReturnValue(task as unknown as ReturnType<typeof getDocument>)
    await expect(openPdf(new ArrayBuffer(8))).rejects.toMatchObject({ name: 'InvalidPDFException' })
    expect(task.destroy).toHaveBeenCalledTimes(1)
  })
})
