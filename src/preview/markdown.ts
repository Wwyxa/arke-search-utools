import DOMPurify from 'dompurify'
import { marked } from 'marked'

const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,/i

export function renderMarkdown(
  source: string,
  window: NonNullable<Parameters<typeof DOMPurify>[0]>,
): string {
  const purifier = DOMPurify(window)
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeType === 1) {
      const element = node as unknown as {
        tagName: string
        setAttribute(name: string, value: string): void
        getAttribute(name: string): string | null
        removeAttribute(name: string): void
      }
      if (element.tagName === 'A') {
        element.setAttribute('target', '_blank')
        element.setAttribute('rel', 'noopener noreferrer')
      }
      if (element.tagName === 'IMG') {
        const src = element.getAttribute('src') ?? ''
        if (!DATA_IMAGE.test(src)) element.removeAttribute('src')
      }
    }
  })
  const html = marked.parse(source, { gfm: true, breaks: true, async: false })
  return purifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'style',
      'iframe',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'textarea',
      'select',
    ],
    FORBID_ATTR: ['style', 'srcset'],
  })
}
