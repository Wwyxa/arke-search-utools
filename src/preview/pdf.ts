import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
import type { PDFPageProxy } from 'pdfjs-dist'

const MAX_EDGE = 1024

export interface PreviewCanvas {
  width: number
  height: number
  getContext(type: '2d'): unknown
}

export interface PdfSession {
  pageCount: number
  render(pageNumber: number, canvas: PreviewCanvas): Promise<void>
  destroy(): Promise<void>
}

export async function openPdf(data: ArrayBuffer): Promise<PdfSession> {
  const task = getDocument({
    data: new Uint8Array(data),
    isEvalSupported: false,
    isOffscreenCanvasSupported: false,
    useWasm: false,
    enableXfa: false,
    maxImageSize: 24_000_000,
    stopAtErrors: true,
  })
  let pdf: Awaited<typeof task.promise>
  try {
    pdf = await task.promise
  } catch (error) {
    await task.destroy()
    throw error
  }
  return {
    pageCount: pdf.numPages,
    async render(pageNumber, canvas) {
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) {
        throw new Error('Invalid PDF page number')
      }
      let page: PDFPageProxy | null = null
      try {
        page = await pdf.getPage(pageNumber)
        const initial = page.getViewport({ scale: 1 })
        const scale = Math.min(2, MAX_EDGE / Math.max(initial.width, initial.height))
        const viewport = page.getViewport({ scale })
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas 2D context is unavailable')
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as CanvasRenderingContext2D,
          viewport,
          annotationMode: AnnotationMode.DISABLE,
          intent: 'display',
        }).promise
      } finally {
        await page?.cleanup()
      }
    },
    destroy: () => task.destroy(),
  }
}

export function pdfErrorMessage(error: unknown): string {
  const name = typeof error === 'object' && error !== null && 'name' in error ? error.name : ''
  if (name === 'PasswordException') return 'PDF 需要密码，无法在预览中读取。'
  if (name === 'InvalidPDFException') return 'PDF 文件损坏或格式无效，无法解码。'
  const detail =
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message.replace(/\s+/g, ' ').trim().slice(0, 200)
      : ''
  return detail ? `PDF 页面渲染失败：${detail}` : 'PDF 页面渲染失败，可使用外部阅读器打开。'
}
