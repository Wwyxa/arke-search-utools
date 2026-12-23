<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import type { Hit, PreviewData } from '../../shared/contracts'
import { fileName, formatSize } from '../results/paths'
import { renderMarkdown } from './markdown'
import type { PreviewPhase } from './usePreview'

const PdfPreview = defineAsyncComponent(() => import('./PdfPreview.vue'))

const props = defineProps<{
  hit: Hit | null
  data: PreviewData | null
  objectUrl: string
  phase: PreviewPhase
  errorMessage: string | null
}>()
const emit = defineEmits<{
  close: []
  retry: []
  open: [hit: Hit]
}>()

const showDetails = ref(false)
const markdownSource = ref(false)
const pdfPages = ref('')
const mediaError = ref(false)
watch(
  () => props.hit?.path,
  () => {
    showDetails.value = false
    markdownSource.value = false
    pdfPages.value = ''
  },
)
const renderedMarkdown = computed(() => {
  if (props.data?.kind !== 'markdown') return ''
  try {
    return renderMarkdown(props.data.text, window)
  } catch {
    return '<p class="preview-markdown-error">Markdown 渲染失败，可切换到源码查看。</p>'
  }
})
function onPdfPages(current: number, total: number) {
  pdfPages.value = `${current} / ${total}`
}
watch(
  () => props.objectUrl,
  () => {
    mediaError.value = false
  },
)

const errorMessages: Record<string, string> = {
  process: '无法读取文件，请检查权限或文件是否仍存在。',
  timeout: '预览读取超时，可重试或直接打开文件。',
  invalid_query: '预览结果已失效，请重新选择文件。',
}
const message = computed(() =>
  props.errorMessage ? (errorMessages[props.errorMessage] ?? '预览失败，请重试。') : '',
)
const modifiedAt = computed(() => {
  if (!props.data?.modifiedAt) return '未知'
  const date = new Date(props.data.modifiedAt)
  return Number.isNaN(date.getTime()) ? '未知' : date.toLocaleString()
})
const detailsVisible = computed(
  () => Boolean(props.hit) && (props.data?.kind === 'info' || showDetails.value),
)
</script>

<template>
  <aside class="preview-panel" aria-label="文件预览">
    <header class="preview-header">
      <button class="preview-back" type="button" @click="emit('close')">← 返回列表</button>
      <template v-if="data?.kind === 'markdown'">
        <span class="preview-caption">Markdown</span>
        <div class="preview-view-toggle" role="group" aria-label="Markdown 查看方式">
          <button type="button" :aria-pressed="!markdownSource" @click="markdownSource = false">
            渲染
          </button>
          <button type="button" :aria-pressed="markdownSource" @click="markdownSource = true">
            源码
          </button>
        </div>
      </template>
      <template v-else-if="data?.kind === 'text'">
        <span class="preview-caption">读取编码 <strong>UTF-8</strong></span>
        <span class="preview-limit">预览前 64 KiB</span>
      </template>
      <template v-else-if="data?.kind === 'pdf'">
        <span class="preview-caption">PDF 预览</span>
        <span class="preview-limit">{{ pdfPages || '正在读取…' }}</span>
      </template>
      <template v-else-if="data?.kind === 'image'">
        <span class="preview-caption">图片预览</span>
        <span class="preview-limit">PNG · 最长边 1024 px</span>
      </template>
      <template v-else-if="data?.kind === 'media'">
        <span class="preview-caption">{{
          data.mediaType === 'video' ? '视频预览' : '音频预览'
        }}</span>
        <span class="preview-limit">{{
          data.mode === 'full' ? '完整播放' : `预览前 ${data.clipSeconds} 秒`
        }}</span>
      </template>
      <template v-else-if="data?.kind === 'archive'">
        <span class="preview-caption">压缩包预览</span>
        <span class="preview-limit">{{ data.entries.length }} 个条目</span>
      </template>
      <strong v-else class="preview-title" :title="hit?.path">{{
        hit ? fileName(hit.path) : '文件预览'
      }}</strong>
      <button
        v-if="hit && data && data.kind !== 'info'"
        class="preview-details-toggle"
        type="button"
        :aria-pressed="showDetails"
        :aria-label="showDetails ? '收起详情' : '查看详情'"
        :title="showDetails ? '收起详情' : '查看详情'"
        @click="showDetails = !showDetails"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6M12 7h.01" />
        </svg>
      </button>
    </header>

    <div v-if="detailsVisible && hit" class="preview-meta">
      <div>
        <span>大小</span><strong>{{ hit.isDir ? '—' : formatSize(hit.size) || '未知' }}</strong>
      </div>
      <div>
        <span>修改</span><strong>{{ modifiedAt }}</strong>
      </div>
      <div class="preview-path">
        <span>路径</span><strong :title="hit.path">{{ hit.path }}</strong>
      </div>
      <button class="secondary compact" type="button" @click="emit('open', hit)">
        {{ hit.isDir ? '打开文件夹' : '打开文件' }}
      </button>
    </div>

    <div class="preview-content" aria-live="polite">
      <div v-if="!hit" class="preview-state">选择一个文件以查看预览</div>
      <div v-else-if="phase === 'loading'" class="preview-state" role="status">
        <span class="spinner"></span>
        <p>正在读取预览…</p>
      </div>
      <div v-else-if="phase === 'error'" class="preview-state preview-error" role="alert">
        <p>{{ message }}</p>
        <button class="secondary compact" type="button" @click="emit('retry')">重试</button>
      </div>
      <template v-else-if="data">
        <div
          v-if="data.kind === 'markdown' && !markdownSource"
          class="preview-markdown"
          v-html="renderedMarkdown"
        ></div>
        <pre
          v-else-if="data.kind === 'text' || (data.kind === 'markdown' && markdownSource)"
          class="preview-text"
          >{{ data.text }}</pre>
        <p
          v-if="(data.kind === 'text' || data.kind === 'markdown') && data.truncated"
          class="preview-note"
        >
          仅显示前 64 KiB，内容已截断
        </p>
        <img
          v-else-if="data.kind === 'image' && objectUrl"
          class="preview-image"
          :src="objectUrl"
          :alt="fileName(hit.path)"
        />
        <PdfPreview
          v-else-if="data.kind === 'pdf'"
          :data="data.data"
          @pages="onPdfPages"
          @open="emit('open', hit)"
        />
        <div v-else-if="data.kind === 'media' && objectUrl" class="preview-media">
          <video
            v-if="data.mediaType === 'video'"
            class="preview-video"
            :src="objectUrl"
            controls
            preload="metadata"
            @error="mediaError = true"
          ></video>
          <audio
            v-else
            class="preview-audio"
            :src="objectUrl"
            controls
            preload="metadata"
            @error="mediaError = true"
          ></audio>
          <p v-if="mediaError" class="preview-media-error" role="alert">
            当前浏览器无法播放此编码，可尝试用外部播放器打开。
            <button class="secondary compact" type="button" @click="emit('open', hit)">
              打开文件
            </button>
          </p>
          <p v-else class="preview-media-note">
            {{
              data.mode === 'full'
                ? '较小文件，正在播放完整内容'
                : `较大文件，仅生成并播放前 ${data.clipSeconds} 秒`
            }}
          </p>
        </div>
        <ul v-else-if="data.kind === 'archive'" class="preview-archive" aria-label="压缩包目录">
          <li v-for="entry in data.entries" :key="entry.path" :class="{ directory: entry.isDir }">
            <span class="archive-icon">{{ entry.isDir ? '📁' : '📄' }}</span>
            <span :title="entry.path">{{ entry.path }}</span>
          </li>
        </ul>
        <p v-if="data.kind === 'archive' && data.truncated" class="preview-note">
          目录条目较多，仅显示前 5000 条
        </p>
        <div v-if="data.kind === 'info'" class="preview-state preview-info">
          <p>{{ data.reason }}</p>
        </div>
      </template>
    </div>
  </aside>
</template>
