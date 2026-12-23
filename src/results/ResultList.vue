<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { Hit } from '../../shared/contracts'
import ResultContextMenu, { type ContextAction } from './ResultContextMenu.vue'
import { fileName, formatSize, parentPath } from './paths'
import { revealRow } from './scroll'

const props = defineProps<{
  hits: Hit[]
  selectedIndex: number
  phase: string
  errorMessage: string | null
  previewOpen: boolean
  loadingMore: boolean
  loadMoreError: string | null
}>()
const emit = defineEmits<{
  select: [index: number]
  open: [hit: Hit]
  example: [query: string]
  retry: []
  loadMore: []
  settings: []
  contextAction: [action: ContextAction, hit: Hit]
}>()

const context = ref<{ hit: Hit; x: number; y: number } | null>(null)
const icons = reactive(new Map<string, string>())
const pendingIcons = new Set<string>()
const rows = computed(() => props.hits.map((hit, index) => ({ hit, index })))
const sentinel = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null
const queryExamples = ['报告*', '*.pdf', 'a?b.*', 'ext:pdf dm:7d']

async function revealSelected() {
  await nextTick()
  const selected = list.value?.querySelector<HTMLElement>('.result-row.selected')
  if (!list.value || !selected) return
  const scroller =
    list.value.scrollHeight > list.value.clientHeight
      ? list.value
      : list.value.closest<HTMLElement>('.results-panel')
  if (scroller) revealRow(scroller, selected)
}

defineExpose({ revealSelected })

function observeSentinel() {
  observer?.disconnect()
  if (sentinel.value) observer?.observe(sentinel.value)
}

onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) emit('loadMore')
    },
    { rootMargin: '120px' },
  )
  observeSentinel()
})

onBeforeUnmount(() => observer?.disconnect())

watch(
  () => [props.hits, props.phase],
  () => void nextTick(observeSentinel),
)

function iconFor(hit: Hit): string {
  const key = hit.isDir ? 'folder' : `.${fileName(hit.path).split('.').pop()?.toLowerCase() ?? ''}`
  if (!icons.has(key) && !pendingIcons.has(key) && typeof utools.getFileIconAsync === 'function') {
    pendingIcons.add(key)
    void utools
      .getFileIconAsync(key)
      .then((icon) => {
        if (icon) icons.set(key, icon)
      })
      .catch(() => undefined)
      .finally(() => pendingIcons.delete(key))
  }
  return icons.get(key) ?? ''
}

function dispatchContextAction(action: ContextAction) {
  if (context.value) emit('contextAction', action, context.value.hit)
}

watch(
  () => props.hits,
  () => {
    context.value = null
  },
)

function showContext(event: MouseEvent, hit: Hit, index: number) {
  event.preventDefault()
  emit('select', index)
  context.value = { hit, x: event.clientX, y: event.clientY }
}
</script>

<template>
  <section class="results-panel" :class="{ 'with-preview': previewOpen }" aria-label="搜索结果">
    <div v-if="phase === 'idle'" class="empty-state search-idle">
      <div class="empty-icon">⌕</div>
      <h2>搜索此电脑上的文件和文件夹</h2>
      <p>输入文件名或 Arke 筛选语法，结果来自本机索引</p>
      <div class="query-examples" aria-label="搜索示例">
        <button
          v-for="query in queryExamples"
          :key="query"
          type="button"
          class="query-example"
          @click="emit('example', query)"
        >
          {{ query }}
        </button>
      </div>
      <details class="syntax-tips">
        <summary>搜索语法提示</summary>
        <div class="syntax-grid">
          <span><code>报告*</code>前缀匹配</span>
          <span><code>a?b.*</code>单字符与后缀</span>
          <span><code>'报告</code>精确匹配</span>
          <span><code>ext:pdf dm:7d</code>组合筛选</span>
        </div>
        <p>支持 <code>*</code> 和 <code>?</code> 通配符；点击上方示例可直接搜索。</p>
      </details>
      <p class="muted privacy-note">不会上传文件内容，也不会保存搜索历史</p>
    </div>
    <div v-else-if="phase === 'waiting' || phase === 'loading'" class="loading-state" role="status">
      <span class="spinner"></span>
      <p>{{ phase === 'waiting' ? '等待输入…' : '正在搜索…' }}</p>
    </div>
    <div v-else-if="phase === 'error'" class="empty-state error-state" role="alert">
      <h2>搜索未完成</h2>
      <p>{{ errorMessage }}</p>
      <div class="error-actions">
        <button class="secondary" type="button" @click="emit('retry')">重试</button>
        <button class="secondary" type="button" @click="emit('settings')">设置</button>
      </div>
    </div>
    <div v-else-if="phase === 'empty'" class="empty-state">
      <div class="empty-icon">∅</div>
      <h2>未找到匹配项</h2>
      <p>试试更短的关键词，或移除部分筛选条件</p>
    </div>
    <template v-else>
      <div ref="list" class="result-list" role="listbox" aria-label="文件列表" tabindex="0">
        <div
          v-for="row in rows"
          :key="row.hit.path"
          class="result-row"
          :class="{ selected: row.index === selectedIndex }"
          tabindex="-1"
          role="option"
          :aria-selected="row.index === selectedIndex"
          :title="row.hit.path"
          @click="emit('select', row.index)"
          @dblclick="emit('open', row.hit)"
          @contextmenu="showContext($event, row.hit, row.index)"
          @keydown.space.prevent="emit('select', row.index)"
        >
          <span class="result-icon">
            <img v-if="iconFor(row.hit)" :src="iconFor(row.hit)" alt="" />
            <span v-else class="file-fallback">{{ row.hit.isDir ? '📁' : '📄' }}</span>
          </span>
          <span class="result-body">
            <span class="result-heading">
              <span class="name-text">{{ fileName(row.hit.path) }}</span>
              <span v-if="!row.hit.isDir" class="result-size">{{
                formatSize(row.hit.size) || '—'
              }}</span>
            </span>
            <span class="result-path">{{ parentPath(row.hit.path) }}</span>
          </span>
        </div>
        <div v-if="loadingMore" class="load-more-status" role="status">正在加载更多…</div>
        <button
          v-else-if="loadMoreError"
          class="secondary load-more-retry"
          type="button"
          @click="emit('loadMore')"
        >
          加载更多失败，点击重试
        </button>
        <div ref="sentinel" class="load-more-sentinel" aria-hidden="true"></div>
      </div>
    </template>
    <slot v-if="previewOpen" name="preview" />
    <ResultContextMenu
      v-if="context"
      :hit="context.hit"
      :x="context.x"
      :y="context.y"
      @action="dispatchContextAction"
      @close="context = null"
    />
  </section>
</template>
