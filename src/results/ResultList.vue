<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { Hit } from '../../shared/contracts'
import type { ResultPhase } from '../search/useSearch'
import ResultContextMenu, { type ContextAction } from './ResultContextMenu.vue'
import { fileName, formatSize, parentPath } from './paths'
import { createHighlighter } from './highlight'
import { revealRow } from './scroll'

const props = defineProps<{
  hits: Hit[]
  displayedQuery: string
  searchId: number | null
  folderError: string
  selectedIndex: number
  phase: ResultPhase
  errorMessage: string | null
  previewOpen: boolean
  loadingMore: boolean
  loadMoreError: string | null
  incomplete: boolean
}>()
const emit = defineEmits<{
  select: [index: number]
  open: [hit: Hit]
  retry: []
  loadMore: []
  settings: []
  contextAction: [action: ContextAction, hit: Hit]
  copySelected: [paths: string[]]
}>()

const context = ref<{ hit: Hit; x: number; y: number } | null>(null)
const icons = reactive(new Map<string, string>())
const pendingIcons = new Set<string>()
const highlight = computed(() => createHighlighter(props.displayedQuery))
const rows = computed(() =>
  props.hits.map((hit, index) => ({
    hit,
    index,
    nameParts: highlight.value.name(fileName(hit.path)),
    pathParts: highlight.value.folder(parentPath(hit.path)),
  })),
)
const sentinel = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

const selectedPaths = ref<Set<string>>(new Set())
const focusIndex = ref(0)
watch([() => props.searchId, () => props.hits], ([id, hits], [previousId]) => {
  context.value = null
  if (!hits.length || (id !== null && id !== previousId)) {
    selectedPaths.value.clear()
    focusIndex.value = props.selectedIndex
    if (hits.length && list.value) void revealSelected()
  }
  void nextTick(observeSentinel)
})

async function revealSelected() {
  await nextTick()
  if (props.searchId === null) return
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
  if (sentinel.value && props.searchId !== null) observer?.observe(sentinel.value)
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
  if (context.value) {
    const hit = context.value.hit
    context.value = null
    emit('contextAction', action, hit)
    void nextTick(() => list.value?.focus())
  }
}

function onRowClick(event: MouseEvent, hit: Hit, index: number) {
  if (!event.shiftKey) focusIndex.value = index
  else if (!selectedPaths.value.size) focusIndex.value = props.selectedIndex
  if (event.ctrlKey || event.metaKey) {
    const next = new Set(selectedPaths.value)
    const current = props.hits[props.selectedIndex]
    if (!next.size && current) next.add(current.path)
    if (next.has(hit.path) && next.size > 1) next.delete(hit.path)
    else next.add(hit.path)
    selectedPaths.value = next
    focusIndex.value = next.has(hit.path)
      ? index
      : props.hits.findIndex((item) => next.has(item.path))
    emit('select', focusIndex.value)
    return
  }
  if (event.shiftKey) {
    const anchor = focusIndex.value
    const from = Math.min(anchor, index)
    const to = Math.max(anchor, index)
    selectedPaths.value = new Set(props.hits.slice(from, to + 1).map((item) => item.path))
    emit('select', index)
    return
  }
  selectedPaths.value = new Set([hit.path])
  emit('select', index)
}

function showContext(event: MouseEvent, hit: Hit, index: number) {
  event.preventDefault()
  focusIndex.value = index
  selectedPaths.value = new Set([hit.path])
  emit('select', index)
  context.value = { hit, x: event.clientX, y: event.clientY }
}

function onDragStart(event: DragEvent, hit: Hit) {
  event.preventDefault()
  if (props.searchId === null || typeof utools.startDrag !== 'function') return
  utools.startDrag(
    selectedPaths.value.has(hit.path) && selectedPaths.value.size > 1
      ? [...selectedPaths.value]
      : hit.path,
  )
}

function onListKeydown(event: KeyboardEvent) {
  if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key)) {
    selectedPaths.value.clear()
  }
  if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    selectedPaths.value = new Set(props.hits.map((hit) => hit.path))
    return
  }
  if (event.key === 'Escape' && selectedPaths.value.size > 0) {
    event.preventDefault()
    selectedPaths.value = new Set()
    return
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey &&
    event.key.toLowerCase() === 'c' &&
    selectedPaths.value.size > 1
  ) {
    event.preventDefault()
    event.stopPropagation()
    emit('copySelected', [...selectedPaths.value])
  }
}
</script>

<template>
  <section class="results-panel" :class="{ 'with-preview': previewOpen }" aria-label="搜索结果">
    <div v-if="folderError" class="empty-state" role="status">{{ folderError }}</div>
    <div v-else-if="phase === 'idle'" class="empty-state search-idle">
      <div class="empty-icon">⌕</div>
      <h2>搜索此电脑上的文件和文件夹</h2>
      <p>输入文件名或 Arke 筛选语法，结果来自本机索引</p>
      <details class="syntax-tips" open>
        <summary>搜索语法提示</summary>
        <div class="syntax-grid">
          <span class="syntax-item warn">
            <code>D:\Work 关键词</code>
            <span>指定路径下搜索</span>
          </span>
          <span><code>报告*</code>前缀匹配</span>
          <span><code>a?b.*</code>单字符通配</span>
          <span><code>'报告</code>精确匹配（无模糊）</span>
          <span><code>"due date"</code>引号保留空格</span>
          <span><code>ext:pdf;docx</code>扩展名筛选</span>
          <span><code>*.png</code>通配符后缀</span>
          <span><code>size:>10mb</code>大于指定大小</span>
          <span><code>size:1mb..10mb</code>大小范围</span>
          <span><code>size:large</code>大小档位</span>
          <span><code>dm:today</code>今天修改</span>
          <span><code>dm:7d</code>最近七天</span>
          <span><code>dm:2026-11</code>指定月份</span>
          <span><code>file:</code>仅文件</span>
          <span><code>folder:</code>仅文件夹</span>
          <span><code>type:image;video</code>类型组合</span>
          <span><code>docs\report</code>目录名辅助查找</span>
          <span><code>content:demo</code>正文搜索（目录内）</span>
        </div>
        <p>支持 <code>*</code> 和 <code>?</code> 通配符；多个条件用空格组合。</p>
      </details>
      <p class="muted privacy-note">不会上传文件内容，也不会保存搜索历史</p>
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
      <div v-if="incomplete" class="incomplete-state">
        <div class="empty-icon">⋯</div>
        <h2>搜索尚未完成，暂未找到结果</h2>
        <p>目录搜索可能因时限或截断只返回部分结果，可重试或缩小范围。</p>
        <button class="secondary" type="button" @click="emit('retry')">重试</button>
      </div>
      <div v-else>
        <div class="empty-icon">∅</div>
        <h2>未找到匹配项</h2>
        <p>试试更短的关键词，或移除部分筛选条件</p>
      </div>
    </div>
    <template v-else>
      <div
        ref="list"
        class="result-list"
        :inert="searchId === null"
        role="listbox"
        aria-multiselectable="true"
        aria-label="文件列表"
        tabindex="0"
        @keydown="onListKeydown"
      >
        <div
          v-for="row in rows"
          :key="row.hit.path"
          class="result-row"
          draggable="true"
          :class="{
            selected: row.index === selectedIndex,
            'multi-selected': selectedPaths.has(row.hit.path) && row.index !== selectedIndex,
          }"
          tabindex="-1"
          role="option"
          :aria-selected="selectedPaths.has(row.hit.path) || row.index === selectedIndex"
          :title="row.hit.path"
          @click="onRowClick($event, row.hit, row.index)"
          @dblclick="emit('open', row.hit)"
          @contextmenu="showContext($event, row.hit, row.index)"
          @dragstart="onDragStart($event, row.hit)"
          @keydown.space.prevent="emit('select', row.index)"
        >
          <span class="result-icon">
            <img v-if="iconFor(row.hit)" draggable="false" :src="iconFor(row.hit)" alt="" />
            <span v-else class="file-fallback">{{ row.hit.isDir ? '📁' : '📄' }}</span>
          </span>
          <span class="result-body">
            <span class="result-heading">
              <span class="name-text">
                <template v-for="(part, index) in row.nameParts" :key="index">
                  <mark v-if="part.match" class="match-text">{{ part.text }}</mark>
                  <template v-else>{{ part.text }}</template>
                </template>
              </span>
              <span v-if="!row.hit.isDir" class="result-size">{{
                formatSize(row.hit.size) || '—'
              }}</span>
            </span>
            <span class="result-path">
              <template v-for="(part, index) in row.pathParts" :key="index">
                <mark v-if="part.match" class="match-text">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </span>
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
