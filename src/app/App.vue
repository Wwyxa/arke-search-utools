<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FilterSidebar from '../results/FilterSidebar.vue'
import ResultList from '../results/ResultList.vue'
import PreviewPanel from '../preview/PreviewPanel.vue'
import DialogDirectorySwitch from '../dialog/DialogDirectorySwitch.vue'
import { usePreview } from '../preview/usePreview'
import SettingsPanel from '../settings/SettingsPanel.vue'
import { useConnection } from '../settings/useConnection'
import { useSearchInput } from '../search/useSearchInput'
import { usePreferences } from '../settings/usePreferences'
import { useSavedFilters } from '../search/useSavedFilters'
import { clearCategory, editFilter, type FilterKey, type SavedFilter } from '../search/filters'
import type { SavedQuery } from '../../shared/preferences'
import { resolveTheme, themeOptions, type Theme } from './theme'
import { fileName, fileManagerPath, parentPath } from '../results/paths'
import {
  clampSidebarWidth,
  defaultSidebarWidth,
  maxSidebarWidth,
  minSidebarWidth,
  restoreSidebarWidth,
  sidebarCollapseWidth,
  snapSidebarWidth,
} from '../results/layout'
import type { Hit } from '../../shared/contracts'
import type { MatchFile, MatchWindow } from '../host'
import { SEARCH_MAX_LIMIT } from '../../shared/query'

const preferences = usePreferences(window.services)
const theme = computed<Theme>({
  get: () => preferences.data.value.theme,
  set: (theme) => {
    preferences.update({ theme })
  },
})
const connection = useConnection(window.services)
const settingsOpen = ref(false)
const featureMode = ref<'search' | 'dialog-switch'>('search')
const dialogSwitch = ref<InstanceType<typeof DialogDirectorySwitch> | null>(null)
const previewOpen = computed({
  get: () => preferences.data.value.previewOpen,
  set: (previewOpen) => {
    preferences.update({ previewOpen })
  },
})
const feedback = ref('')
const input = useSearchInput(window.services, utools)
const { search, folderName, folderError, hostError } = input
const notice = computed(() => preferences.error.value || hostError.value || feedback.value)
const savedFilters = useSavedFilters(preferences)
const resultList = ref<InstanceType<typeof ResultList> | null>(null)
const preview = usePreview(
  window.services,
  previewOpen,
  search.hits,
  search.selectedIndex,
  search.searchId,
)
const sidebarWidth = ref(restoreSidebarWidth(Number(preferences.data.value.sidebarWidth)))
const viewportWidth = ref(window.innerWidth)
const sidebarDragging = ref(false)
const compactViewport = computed(() => viewportWidth.value <= 760)
const visibleSidebarWidth = computed(() => (compactViewport.value ? 56 : sidebarWidth.value))
const sidebarCollapsed = computed(() => visibleSidebarWidth.value < sidebarCollapseWidth)
const workspaceStyle = computed(() => ({
  gridTemplateColumns: `${visibleSidebarWidth.value}px minmax(0, 1fr)`,
}))
let sidebarDrag: { startX: number; startWidth: number } | null = null
let session = 0

const selectedHit = computed(() => search.selected.value)
const resultSummaryTitle = computed(() => {
  if (search.loadingMore.value) return '正在加载更多…'
  if (search.loadMoreError.value) return '加载更多失败，可在列表底部重试'
  if (search.hasMore.value) return '滚动加载更多'
  if (search.displayedHits.value.length === SEARCH_MAX_LIMIT && search.incomplete.value)
    return '已达接口上限'
  return ''
})
function applyTheme() {
  const dark = resolveTheme(
    theme.value,
    typeof utools.isDarkColors === 'function' ? utools.isDarkColors() : undefined,
    matchMedia('(prefers-color-scheme: dark)').matches,
  )
  document.documentElement.dataset.theme = dark
}
watch(theme, applyTheme, { immediate: true })
const themeQuery = matchMedia('(prefers-color-scheme: dark)')
const onSystemThemeChange = () => {
  if (theme.value === 'system') applyTheme()
}
themeQuery.addEventListener('change', onSystemThemeChange)

function openSettings() {
  settingsOpen.value = true
  input.suspend()
  dialogSwitch.value?.leave()
  connection.cancel()
  utools.removeSubInput()
}

function closeSettings() {
  if (!connection.configured.value) return
  settingsOpen.value = false
  if (featureMode.value === 'dialog-switch') dialogSwitch.value?.start()
  else input.resume(true)
}

async function choose() {
  const currentSession = session
  await connection.choose()
  if (currentSession !== session || !connection.configured.value || connection.settingsError.value)
    return
  if (featureMode.value === 'search') void connection.check()
  closeSettings()
}

function applyCategory(value: string | null) {
  const cleared = clearCategory(search.query.value)
  feedback.value = cleared.error ?? ''
  if (cleared.error) return
  if (value?.startsWith('type:')) {
    const edit = editFilter(cleared.query, 'type', value.slice(5))
    if (edit.error) feedback.value = edit.error
    else input.edit(edit.query, null)
    return
  }
  input.edit(cleared.query, value === 'file:' ? 'file' : value === 'folder:' ? 'folder' : null)
}

function applyFilter(key: FilterKey, value: string | null) {
  const edit = editFilter(search.query.value, key, value)
  feedback.value = edit.error ?? ''
  if (!edit.error)
    input.edit(edit.query, key === 'file' || key === 'folder' ? null : search.kind.value)
}

function currentQuery(): SavedQuery | null {
  if (!input.confirmed.value) {
    feedback.value = '请先确认搜索范围。'
    return null
  }
  return {
    text: search.query.value,
    scope: search.scope.value,
    path: search.path.value,
    kind: search.kind.value,
  }
}

const activeSavedId = computed(() => {
  const current = {
    text: search.query.value,
    scope: search.scope.value,
    path: search.path.value,
    kind: search.kind.value,
  }
  return (
    savedFilters.filters.value.find(
      (filter) =>
        filter.text === current.text &&
        filter.scope === current.scope &&
        filter.path === current.path &&
        filter.kind === current.kind,
    )?.id ?? null
  )
})

function applySavedFilter(filter: SavedFilter) {
  feedback.value = ''
  input.applySaved(filter)
}

function saveCurrentFilter(name: string) {
  const query = currentQuery()
  if (!query) return
  feedback.value = savedFilters.save(name, query) ? `已保存查询「${name}」` : ''
}

function renameSavedFilter(filter: SavedFilter, name: string) {
  feedback.value = savedFilters.update(filter.id, { name }) ? '已重命名为「' + name + '」' : ''
}

function updateSavedFilter(filter: SavedFilter) {
  const query = currentQuery()
  if (!query) return
  feedback.value = savedFilters.update(filter.id, query)
    ? '已将「' + filter.name + '」更新为当前查询'
    : ''
}

function removeSavedFilter(filter: SavedFilter) {
  feedback.value = savedFilters.remove(filter.id) ? '已删除筛选「' + filter.name + '」' : ''
}

function exitFolderScope() {
  if (input.exit()) feedback.value = '已退出文件夹搜索'
}

async function openHit(target: Hit) {
  if (!search.hits.value.includes(target)) return
  const currentSession = session
  feedback.value = ''
  const error = await utools.shellOpenPath(target.path)
  if (currentSession !== session) return
  feedback.value = error || `已打开：${fileName(target.path)}`
}
function copyPath(target = selectedHit.value) {
  if (!target) return
  feedback.value = utools.copyText(target.path) ? '已复制路径' : '复制路径失败'
}
function copySelectedPaths(paths: string[]) {
  if (!paths.length || search.searchId.value === null) return
  feedback.value = utools.copyText(paths.join('\n'))
    ? `已复制 ${paths.length} 条路径`
    : '复制路径失败'
}
function copyFile(target = selectedHit.value) {
  if (!target) return
  feedback.value = utools.copyFile(target.path) ? '已复制文件' : '复制文件失败'
}
function copyName(target = selectedHit.value) {
  if (!target) return
  feedback.value = utools.copyText(fileName(target.path)) ? '已复制文件名' : '复制文件名失败'
}
function copyParent(target = selectedHit.value) {
  if (!target) return
  feedback.value = utools.copyText(parentPath(target.path)) ? '已复制上级目录' : '复制上级目录失败'
}
async function reveal(target = selectedHit.value) {
  if (!target) return
  const currentSession = session
  feedback.value = ''
  const error = await utools.shellOpenPath(fileManagerPath(target))
  if (currentSession !== session) return
  feedback.value = error
    ? '打开文件管理器失败，请重试'
    : target.isDir
      ? '已打开文件夹'
      : '已打开文件所在文件夹'
}
function runContextAction(action: string, hit: Hit) {
  if (!search.hits.value.includes(hit)) return
  if (action === 'open') void openHit(hit)
  else if (action === 'reveal') void reveal(hit)
  else if (action === 'copyPath') copyPath(hit)
  else if (action === 'copyFile') copyFile(hit)
  else if (action === 'copyName') copyName(hit)
  else if (action === 'copyParent') copyParent(hit)
  else if (action === 'searchBelow' && hit.isDir && input.replace(hit.path))
    feedback.value = `已切换到「${folderName.value}」内搜索`
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (
    event.defaultPrevented ||
    settingsOpen.value ||
    event.isComposing ||
    target?.closest('input, select, summary, [role="separator"]')
  )
    return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    search.move(1)
    void resultList.value?.revealSelected()
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    search.move(-1)
    void resultList.value?.revealSelected()
  } else if (event.key === 'Home') {
    event.preventDefault()
    search.select(0)
    void resultList.value?.revealSelected()
  } else if (event.key === 'End') {
    event.preventDefault()
    search.select(Math.max(0, search.hits.value.length - 1))
    void resultList.value?.revealSelected()
  } else if (event.key === 'PageDown') {
    event.preventDefault()
    search.select(Math.min(search.hits.value.length - 1, search.selectedIndex.value + 10))
    void resultList.value?.revealSelected()
  } else if (event.key === 'PageUp') {
    event.preventDefault()
    search.select(Math.max(0, search.selectedIndex.value - 10))
    void resultList.value?.revealSelected()
  } else if (
    event.key === 'Enter' &&
    selectedHit.value &&
    search.searchId.value !== null &&
    (!target?.closest('button') || Boolean(target?.closest('.result-row')))
  ) {
    event.preventDefault()
    if (event.ctrlKey) void reveal()
    else void openHit(selectedHit.value)
  } else if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    copyPath()
  } else if (event.ctrlKey && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    copyFile()
  } else if (event.altKey && event.key === 'ArrowLeft') {
    event.preventDefault()
    if (input.back())
      feedback.value = folderName.value ? `已返回「${folderName.value}」内搜索` : '已返回全电脑搜索'
  } else if (event.key === 'F5') {
    event.preventDefault()
    input.retry()
  }
}

function saveSidebarWidth(value: number) {
  sidebarWidth.value = snapSidebarWidth(value)
  if (
    sidebarWidth.value >= sidebarCollapseWidth &&
    !preferences.update({ sidebarWidth: sidebarWidth.value })
  ) {
    sidebarWidth.value = restoreSidebarWidth(Number(preferences.data.value.sidebarWidth))
  }
}

function onSidebarPointerMove(event: PointerEvent) {
  if (!sidebarDrag) return
  event.preventDefault()
  sidebarWidth.value = clampSidebarWidth(
    sidebarDrag.startWidth + event.clientX - sidebarDrag.startX,
  )
}

function finishSidebarDrag() {
  if (!sidebarDrag) return
  saveSidebarWidth(sidebarWidth.value)
  sidebarDragging.value = false
  sidebarDrag = null
  document.removeEventListener('pointermove', onSidebarPointerMove)
  document.removeEventListener('pointerup', finishSidebarDrag)
  document.removeEventListener('pointercancel', finishSidebarDrag)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

function startSidebarResize(event: PointerEvent) {
  if (compactViewport.value) return
  event.preventDefault()
  sidebarDrag = { startX: event.clientX, startWidth: visibleSidebarWidth.value }
  sidebarDragging.value = true
  document.addEventListener('pointermove', onSidebarPointerMove)
  document.addEventListener('pointerup', finishSidebarDrag)
  document.addEventListener('pointercancel', finishSidebarDrag)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function resizeSidebarWithKeyboard(event: KeyboardEvent) {
  if (compactViewport.value) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopPropagation()
    const collapsed = sidebarWidth.value < sidebarCollapseWidth
    const next =
      event.key === 'ArrowRight'
        ? collapsed
          ? sidebarCollapseWidth
          : sidebarWidth.value + 8
        : sidebarWidth.value - 8
    saveSidebarWidth(next)
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    event.stopPropagation()
    saveSidebarWidth(event.key === 'Home' ? minSidebarWidth : maxSidebarWidth)
  }
}

function onViewportResize() {
  viewportWidth.value = window.innerWidth
}

onMounted(() => {
  window.addEventListener('resize', onViewportResize)
  utools.onPluginEnter(async (action) => {
    const enteredSession = ++session
    const switchingFromDialog = dialogSwitch.value && action.code !== 'arke-dialog-switch'
    dialogSwitch.value?.leave()
    featureMode.value = action.code === 'arke-dialog-switch' ? 'dialog-switch' : 'search'
    connection.leave()
    utools.removeSubInput()
    applyTheme()
    settingsOpen.value = false
    feedback.value = ''
    if (switchingFromDialog) {
      // 旧面板卸载时会移除子输入框，等它完成后再绑定搜索框。
      await nextTick()
      if (enteredSession !== session) return
    }
    if (featureMode.value === 'search') {
      const entry =
        action.type === 'window' && action.code === 'arke-window-search'
          ? (action.payload as MatchWindow)
          : action.type === 'files' && action.code === 'arke-folder-search'
            ? ((action.payload as MatchFile[]).find((file) => file.isDirectory)?.path ?? '')
            : null
      input.begin(entry)
    } else input.leave()
    await connection.enter()
    if (enteredSession !== session || settingsOpen.value) return
    if (!connection.configured.value) {
      openSettings()
      return
    }
    if (featureMode.value === 'dialog-switch') {
      await nextTick()
      if (enteredSession === session && !settingsOpen.value) dialogSwitch.value?.start()
    } else {
      void connection.check()
      input.resume()
    }
  })
  utools.onPluginOut(leavePlugin)
})

function leavePlugin() {
  session += 1
  finishSidebarDrag()
  input.leave()
  dialogSwitch.value?.leave()
  connection.leave()
  settingsOpen.value = false
  utools.removeSubInput()
}

onBeforeUnmount(() => {
  leavePlugin()
  window.removeEventListener('resize', onViewportResize)
  themeQuery.removeEventListener('change', onSystemThemeChange)
})
</script>

<template>
  <DialogDirectorySwitch
    v-if="featureMode === 'dialog-switch'"
    ref="dialogSwitch"
    :configured="connection.configured.value"
    @settings="openSettings"
  />
  <main v-else class="app-shell" @keydown="onKeydown">
    <div class="workspace" :class="{ resizing: sidebarDragging }" :style="workspaceStyle">
      <FilterSidebar
        :query="search.query.value"
        :collapsed="sidebarCollapsed"
        :preferences="preferences"
        :kind="search.kind.value"
        :folder-name="folderName"
        :confirmed="input.confirmed.value"
        :saved-filters="savedFilters.filters.value"
        :active-saved-id="activeSavedId"
        @category="applyCategory"
        @edit="applyFilter"
        @save="saveCurrentFilter"
        @apply="applySavedFilter"
        @rename="renameSavedFilter"
        @update="updateSavedFilter"
        @remove="removeSavedFilter"
        @exit-folder="exitFolderScope"
      />
      <div
        class="sidebar-resizer"
        :class="{ disabled: compactViewport }"
        role="separator"
        tabindex="0"
        aria-label="调整侧边栏宽度"
        aria-orientation="vertical"
        :aria-valuenow="visibleSidebarWidth"
        aria-valuemin="56"
        aria-valuemax="320"
        :title="compactViewport ? '窗口较窄，侧边栏保持图标模式' : '拖动调整宽度，双击恢复默认'"
        :style="{ left: `${visibleSidebarWidth - 4}px` }"
        @pointerdown="startSidebarResize"
        @keydown="resizeSidebarWithKeyboard"
        @dblclick="saveSidebarWidth(defaultSidebarWidth)"
      ></div>
      <ResultList
        ref="resultList"
        :aria-busy="search.busy.value || (!input.confirmed.value && !folderError)"
        :hits="search.displayedHits.value"
        :displayed-query="search.displayedQuery.value"
        :search-id="search.searchId.value"
        :folder-error="folderError"
        :selected-index="search.selectedIndex.value"
        :phase="search.displayPhase.value"
        :error-message="search.error.value ? connection.errorMessages[search.error.value] : null"
        :preview-open="previewOpen"
        :loading-more="search.loadingMore.value"
        :load-more-error="
          search.loadMoreError.value ? connection.errorMessages[search.loadMoreError.value] : null
        "
        :incomplete="search.incomplete.value"
        @select="search.select"
        @open="openHit"
        @retry="input.retry"
        @load-more="search.loadMore"
        @settings="openSettings"
        @context-action="runContextAction"
        @copy-selected="copySelectedPaths"
      >
        <template #preview>
          <PreviewPanel
            :hit="selectedHit"
            :data="preview.data.value"
            :object-url="preview.objectUrl.value"
            :phase="preview.phase.value"
            :error-message="preview.error.value"
            @close="previewOpen = false"
            @retry="preview.retry"
            @open="openHit"
          />
        </template>
      </ResultList>
    </div>

    <footer class="statusbar">
      <div class="status-left">
        <template v-if="folderError">
          <button
            class="window-action"
            type="button"
            :disabled="search.busy.value"
            @click="input.choose"
          >
            选择文件夹
          </button>
          <button
            class="window-action secondary"
            type="button"
            :disabled="search.busy.value"
            @click="input.retry"
          >
            重试
          </button>
        </template>
        <button
          class="icon-button"
          type="button"
          aria-label="设置"
          title="设置"
          @click="openSettings"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6M9 15v6" />
          </svg>
        </button>
        <span class="result-summary" :title="resultSummaryTitle">{{
          search.resultSummary.value
        }}</span>
        <span v-if="folderName" class="window-scope" :title="search.path.value ?? undefined">
          {{ folderName }} 内搜索
        </span>
      </div>
      <div class="footer-right">
        <span
          v-if="notice"
          :title="notice"
          :class="{ error: hostError || preferences.error.value }"
          role="status"
          >{{ notice }}</span
        >
        <span v-if="search.elapsed.value !== null">用时 {{ search.elapsed.value }} ms</span>
        <button
          class="preview-toggle"
          :class="{ active: previewOpen }"
          type="button"
          role="switch"
          :aria-checked="previewOpen"
          :aria-label="previewOpen ? '关闭文件预览' : '开启文件预览'"
          :title="previewOpen ? '关闭文件预览' : '开启文件预览'"
          @click="previewOpen = !previewOpen"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M15 4v16" />
          </svg>
        </button>
      </div>
    </footer>
  </main>

  <div v-if="settingsOpen" class="modal-backdrop">
    <SettingsPanel
      :arke-path="connection.settings.value.arkePath"
      :loading="connection.settingsLoading.value"
      :error-code="connection.settingsError.value"
      :choosing="connection.choosing.value"
      :checking="connection.checking.value"
      :connection-state="connection.connectionState.value"
      :connection-error="connection.connectionError.value"
      :messages="connection.errorMessages"
      :preference-error="preferences.error.value"
      :theme="theme"
      :theme-options="themeOptions"
      @choose="choose"
      @check="connection.check"
      @theme="theme = $event"
      @close="closeSettings"
    />
  </div>
</template>
