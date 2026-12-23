import { renderToString } from 'vue/server-renderer'
import { h } from 'vue'
import { describe, expect, it } from 'vitest'
import PreviewPanel from '../src/preview/PreviewPanel.vue'
import type { Hit, PreviewData } from '../shared/contracts'

const hit: Hit = { path: 'D:\\notes.txt', isDir: false, size: 100 }

async function renderText(text: string, truncated: boolean) {
  const data: PreviewData = { kind: 'text', hit, modifiedAt: null, text, truncated }
  return renderToString(
    h(PreviewPanel, {
      hit,
      data,
      objectUrl: '',
      phase: 'ready',
      errorMessage: null,
    }),
  )
}

describe('PreviewPanel', () => {
  it('renders complete text content', async () => {
    const html = await renderText('第一行\n第二行', false)
    expect(html).toContain('第一行\n第二行')
    expect(html).not.toContain('内容已截断')
  })

  it('renders truncated text before the truncation notice', async () => {
    const html = await renderText('<script>alert(1)</script>\n正文', true)
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('正文')
    expect(html).toContain('仅显示前 64 KiB，内容已截断')
    expect(html.indexOf('正文')).toBeLessThan(html.indexOf('仅显示前 64 KiB'))
    expect(html).not.toContain('预览内容不可用')
  })
})
