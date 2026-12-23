<script setup lang="ts">
import { ref, watch } from 'vue'
import { openPdf, pdfErrorMessage, type PdfSession } from './pdf'

const props = defineProps<{ data: ArrayBuffer }>()
const emit = defineEmits<{ open: []; pages: [current: number, total: number] }>()
const canvas = ref<HTMLCanvasElement | null>(null)
const session = ref<PdfSession | null>(null)
const pageNumber = ref(1)
const pageCount = ref(0)
const busy = ref(true)
const error = ref('')

watch([pageNumber, pageCount], ([current, total]) => emit('pages', current, total))

async function showPage() {
  const current = session.value
  const target = canvas.value
  if (!current || !target || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await current.render(pageNumber.value, target)
  } catch (cause) {
    if (session.value === current) error.value = pdfErrorMessage(cause)
  } finally {
    if (session.value === current) busy.value = false
  }
}

function turnPage(delta: number) {
  const next = pageNumber.value + delta
  if (busy.value || next < 1 || next > pageCount.value) return
  pageNumber.value = next
  void showPage()
}

watch(
  () => props.data,
  async (data, _previous, onCleanup) => {
    let disposed = false
    onCleanup(() => {
      disposed = true
      const current = session.value
      session.value = null
      void current?.destroy()
    })
    session.value = null
    pageNumber.value = 1
    pageCount.value = 0
    busy.value = true
    error.value = ''
    try {
      const opened = await openPdf(data)
      if (disposed) {
        await opened.destroy()
        return
      }
      session.value = opened
      pageCount.value = opened.pageCount
      busy.value = false
      await showPage()
    } catch (cause) {
      if (!disposed) {
        error.value = pdfErrorMessage(cause)
        busy.value = false
      }
    }
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <div class="preview-pdf-view">
    <div class="preview-pdf-stage">
      <canvas
        v-show="!busy && !error"
        ref="canvas"
        class="preview-image preview-pdf"
        :aria-label="`PDF 第 ${pageNumber} 页`"
      ></canvas>
      <p v-if="busy" class="preview-state" role="status">
        <span class="spinner"></span>
        正在渲染 PDF 第 {{ pageNumber }} 页…
      </p>
      <div v-if="error" class="preview-state preview-error" role="alert">
        <p>{{ error }}</p>
        <button class="secondary compact" type="button" @click="emit('open')">打开文件</button>
      </div>
      <button
        v-if="pageCount"
        class="preview-page-button previous"
        type="button"
        aria-label="上一页"
        title="上一页"
        :disabled="busy || pageNumber <= 1"
        @click="turnPage(-1)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>
      </button>
      <button
        v-if="pageCount"
        class="preview-page-button next"
        type="button"
        aria-label="下一页"
        title="下一页"
        :disabled="busy || pageNumber >= pageCount"
        @click="turnPage(1)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
    </div>
  </div>
</template>
