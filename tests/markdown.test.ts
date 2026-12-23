import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../src/preview/markdown'

function windowForDocument() {
  return new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://plugin.invalid/',
  }).window
}

describe('renderMarkdown', () => {
  it('sanitizes scripts, event handlers, styles and embedded documents', () => {
    const source = [
      '<script>globalThis.pwned = true</script>',
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)" onclick="alert(1)" style="color:red">link</a>',
      '<iframe src="https://example.invalid/"></iframe>',
      '<form><input name="secret"></form>',
      '<svg onload="alert(1)"></svg>',
    ].join('\n')
    const window = windowForDocument()
    const html = renderMarkdown(source, window)
    window.document.body.innerHTML = html
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('style=')
    expect(window.document.body.querySelector('script, iframe, form, input')).toBeNull()
  })

  it('allows safe links with noopener and does not load remote images', () => {
    const window = windowForDocument()
    const html = renderMarkdown(
      '[site](https://example.invalid/)\n\n![remote](https://example.invalid/track.png)\n\n![inline](data:image/png;base64,AAAA)',
      window,
    )
    window.document.body.innerHTML = html
    const link = window.document.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://example.invalid/')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    const images = window.document.querySelectorAll('img')
    expect(images[0]?.hasAttribute('src')).toBe(false)
    expect(images[1]?.getAttribute('src')).toBe('data:image/png;base64,AAAA')
  })
})
