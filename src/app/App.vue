<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FilterSidebar from '../results/FilterSidebar.vue'
import ResultList from '../results/ResultList.vue'
import PreviewPanel from '../preview/PreviewPanel.vue'
import DialogDirectorySwitch from '../dialog/DialogDirectorySwitch.vue'
import { usePreview } from '../preview/usePreview'
import SettingsPanel from '../settings/SettingsPanel.vue'
import { useConnection } from '../settings/useConnection'
import { useSearch } from '../search/useSearch'
import { useSavedFilters } from '../search/useSavedFilters'
import {
  clearCategory,
  editFilter,
  savedFilterName,
  type FilterKey,
  type SavedFilter,
} from '../search/filters'
import type { SavedQuery } from '../search/useSavedFilters'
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
import {
  SEARCH_MAX_LIMIT,
  isNetworkPath,
  normalizeFolderPath,
  parseHandwrittenScope,
  queryWithoutFolderPrefix,
} from '../../shared/query'
import type { HandwrittenScope } from '../../shared/query'

const savedTheme = localStorage.getItem('theme')
const theme = ref<Theme>(
  themeOptions.some((item) => item.value === savedTheme) ? (savedTheme as Theme) : 'system',
)
const connection = useConnection(window.services)
const searchReady = ref(false)
const settingsOpen = ref(false)
const featureMode = ref<'search' | 'dialog-switch'>('search')
const dialogSwitch = ref<InstanceType<typeof DialogDirectorySwitch> | null>(null)
const previewOpen = ref(localStorage.getItem('previewOpen') === 'true')
watch(previewOpen, (value) => localStorage.setItem('previewOpen', String(value)))
const hostError = ref('')
const feedback = ref('')
const search = useSearch(window.services, searchReady)
const savedFilters = useSavedFilters()
const resultList = ref<InstanceType<typeof ResultList> | null>(null)
const windowSearch = ref(false)
const folderResolving = ref(false)
const folderScope = ref<{ path: string; displayName: string } | null>(null)
const windowDirectory = ref<{ path: string; displayName: string } | null>(null)
const folderError = ref('')
let previousFolderScope: { path: string; displayName: string } | null = null
let handwrittenScopeActive = false
const preview = usePreview(
  window.services,
  previewOpen,
  search.previewHits,
  search.previewSelectedIndex,
  search.searchId,
)
const sidebarWidth = ref(restoreSidebarWidth(Number(localStorage.getItem('sidebarWidth'))))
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
let lastSyncedQuery = ''
const HANDWRITTEN_SETTLE_MS = 500
let handwrittenTimer: ReturnType<typeof setTimeout> | undefined
let windowLastPayload: MatchWindow | null = null
const windowPlaceholder = computed(() =>
  folderResolving.value
    ? '正在确定窗口目录…'
    : folderScope.value
      ? `"${folderScope.value.displayName}" 内搜索`
      : windowSearch.value
        ? '正在确定窗口目录…'
        : '搜索文件和文件夹',
)

function resetWindowScope() {
  windowSearch.value = false
  folderResolving.value = false
  windowDirectory.value = null
  folderScope.value = null
  previousFolderScope = null
  handwrittenScopeActive = false
  windowLastPayload = null
  folderError.value = ''
  search.setScope('computer', null, null)
}

function displayNameFor(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  if (/^[a-z]:\\?$/i.test(trimmed)) return trimmed.toUpperCase()
  const segments = trimmed.split(/[\\/]/).filter(Boolean)
  return segments.at(-1) ?? path
}

function applyFolderScope(path: string, displayName: string) {
  folderScope.value = { path, displayName }
  search.setScope('folder', path, null)
}

async function resolveWindowDirectory(source: MatchWindow) {
  folderResolving.value = true
  folderError.value = ''
  const result = await window.services.resolveWindowDirectory(source)
  if (result.status === 'error') {
    folderResolving.value = false
    folderError.value = connection.errorMessages[result.code] ?? '无法确定来源窗口的文件夹。'
    return
  }
  const data = result.data
  if (data.status === 'needs_selection') {
    folderResolving.value = false
    folderError.value = '无法确定当前窗口的文件夹，请选择文件夹或重试。'
    return
  }
  if (data.status === 'error') {
    folderResolving.value = false
    folderError.value = connection.errorMessages[data.code] ?? '无法确定来源窗口的文件夹。'
    return
  }
  windowDirectory.value = { path: data.path, displayName: data.displayName }
  applyFolderScope(data.path, data.displayName)
  folderResolving.value = false
  searchReady.value = true
  await nextTick()
  if (windowSearch.value) attachInput(windowPlaceholder.value)
  if (search.query.value.trim()) search.setQuery(search.query.value, true)
  else search.setQuery('*', true)
}

async function chooseWindowFolder() {
  const result = await window.services.chooseFolder()
  if (result.status === 'error') {
    folderError.value = connection.errorMessages[result.code] ?? '选择文件夹失败。'
    return
  }
  if (result.status !== 'ok') return
  windowDirectory.value = { path: result.data, displayName: displayNameFor(result.data) }
  applyFolderScope(result.data, displayNameFor(result.data))
  searchReady.value = true
  attachInput(windowPlaceholder.value)
  if (search.query.value.trim()) search.setQuery(search.query.value, true)
  else search.setQuery('*', true)
}

const selectedHit = computed(() => search.selected.value)
const resultSummaryText = computed(() => {
  const count = search.hits.value.length
  return `已显示 ${count} 条`
})
const resultSummaryTitle = computed(() => {
  const count = search.hits.value.length
  const total = search.total.value
  if (search.loadingMore.value) return '正在加载更多…'
  if (search.loadMoreError.value) return '加载更多失败，点击重试'
  if (search.hasMore.value) {
    return total === null
      ? '总数未知，滚动加载更多'
      : `共 ${total.toLocaleString()} 条，滚动加载更多`
  }
  if (total !== null) return `共 ${total.toLocaleString()} 条`
  if (count === SEARCH_MAX_LIMIT) return '已达接口上限'
  return ''
})
function applyTheme() {
  const dark = resolveTheme(
    theme.value,
    typeof utools.isDarkColors === 'function' ? utools.isDarkColors() : undefined,
    matchMedia('(prefers-color-scheme: dark)').matches,
  )
  document.documentElement.dataset.theme = dark
  localStorage.setItem('theme', theme.value)
}
watch(theme, applyTheme, { immediate: true })
const themeQuery = matchMedia('(prefers-color-scheme: dark)')
const onSystemThemeChange = () => {
  if (theme.value === 'system') applyTheme()
}
themeQuery.addEventListener('change', onSystemThemeChange)

function onSubInputChange(text: string) {
  if (text === lastSyncedQuery) return
  const parsed = parseHandwrittenScope(text)
  if (parsed) {
    previousFolderScope = folderScope.value
    applyFolderScope(parsed.path, displayNameFor(parsed.path))
    handwrittenScopeActive = true
    // 路径保留在输入框中，仅把路径后的文本作为查询
    scheduleHandwrittenQuery(parsed, text)
    return
  }
  if (handwrittenTimer) {
    clearTimeout(handwrittenTimer)
    handwrittenTimer = undefined
  }
  if (handwrittenScopeActive) {
    // 手写路径被删除或编辑成普通关键词：取消文件夹搜索模式，回到全电脑搜索。
    // 窗口入口与其余范围入口清空关键词仍保留已确定的目录范围，二者语义不同。
    handwrittenScopeActive = false
    folderScope.value = null
    search.setScope('computer', null, null)
    lastSyncedQuery = text
    search.setQuery(text, true)
    return
  }
  // 只有窗口入口才有“回到窗口范围”的概念；否则（文件夹右键、选中文件夹入口）
  // 一旦确定目录范围，继续输入关键词必须保持该目录，不能退化为全盘
  if (windowDirectory.value && folderScope.value?.path !== windowDirectory.value.path) {
    folderScope.value = windowDirectory.value
    search.setScope('folder', windowDirectory.value.path, null)
  }
  lastSyncedQuery = text
  search.setQuery(queryWithoutFolderPrefix(text, currentFolderPath()), true)
}

/** 手写路径：停顿后确认路径存在再查询。输入过程中不发 Arke 请求，路径尚未补全时继续等待下一键。 */
function scheduleHandwrittenQuery(parsed: HandwrittenScope, text: string) {
  if (handwrittenTimer) clearTimeout(handwrittenTimer)
  handwrittenTimer = setTimeout(() => {
    handwrittenTimer = undefined
    void finalizeHandwrittenQuery(parsed, text)
  }, HANDWRITTEN_SETTLE_MS)
}

async function finalizeHandwrittenQuery(parsed: HandwrittenScope, text: string) {
  if (!handwrittenScopeActive || currentFolderPath() !== parsed.path) return
  if (isNetworkPath(parsed.path)) {
    // UNC 根目录不做本地存在性检查（可能走网络且慢），直接交给 Arke 判定
    search.setQuery(parsed.query || '*', true)
    lastSyncedQuery = text
    return
  }
  const result = await window.services.pathExists(parsed.path)
  if (result.status !== 'ok' || !result.data) return
  if (!handwrittenScopeActive || currentFolderPath() !== parsed.path) return
  search.setQuery(parsed.query || '*', true)
  lastSyncedQuery = text
}

function currentFolderPath(): string | null {
  return folderScope.value?.path ?? windowDirectory.value?.path ?? null
}

function attachInput(placeholder: string) {
  lastSyncedQuery = search.query.value
  const accepted = utools.setSubInput(({ text }) => onSubInputChange(text), placeholder, true)
  if (!accepted) hostError.value = '无法启用搜索输入框，请退出后重新进入。'
}

/** 范围变化后刷新占位文本；输入框文本保持不变。 */
function refreshScopePlaceholder() {
  if (!folderScope.value) return
  lastSyncedQuery = search.query.value
  utools.setSubInput(({ text }) => onSubInputChange(text), windowPlaceholder.value, true)
}

async function activateSearch() {
  if (featureMode.value !== 'search') return
  if (session === 0 || !connection.configured.value) return
  searchReady.value = true
  if (settingsOpen.value) utools.removeSubInput()
  else attachInput('搜索文件和文件夹')
}
watch(
  () => connection.configured.value,
  () => void activateSearch(),
  { immediate: true },
)

async function connectAndSearch() {
  if (featureMode.value !== 'search') return
  if (!connection.configured.value) return
  await connection.check()
  if (connection.connectionState.value === 'success' && !settingsOpen.value) search.start()
  else if (!settingsOpen.value) {
    searchReady.value = true
    attachInput('搜索文件和文件夹')
  }
}
watch(
  () => connection.settings.value.arkePath,
  () => void connectAndSearch(),
)

async function openSettings() {
  settingsOpen.value = true
  searchReady.value = false
  search.stop()
  dialogSwitch.value?.leave()
  connection.cancel()
  utools.removeSubInput()
}

function closeSettings() {
  settingsOpen.value = false
  if (featureMode.value === 'dialog-switch') {
    dialogSwitch.value?.start()
    return
  }
  if (windowSearch.value) {
    searchReady.value = connection.configured.value
    if (!searchReady.value || !windowLastPayload) return
    if (folderScope.value) {
      attachInput(windowPlaceholder.value)
      if (search.query.value.trim()) search.setQuery(search.query.value, true)
      else search.setQuery('*', true)
    } else {
      void resolveWindowDirectory(windowLastPayload)
    }
    return
  }
  searchReady.value = connection.configured.value
  if (searchReady.value) {
    attachInput('搜索文件和文件夹')
    if (search.query.value && !utools.setSubInputValue(search.query.value)) {
      lastSyncedQuery = search.query.value
      hostError.value = '恢复搜索输入失败，请重新输入查询。'
    }
  }
  search.start()
}

async function choose() {
  await connection.choose()
  if (connection.settings.value.arkePath && !connection.settingsError.value) closeSettings()
}

function updateQuery(next: string, immediate = false) {
  hostError.value = ''
  const previous = lastSyncedQuery
  lastSyncedQuery = next
  if (next && !settingsOpen.value && !utools.setSubInputValue(next)) {
    lastSyncedQuery = previous
    hostError.value = '搜索输入框更新失败，请重试。'
    return
  }
  search.setQuery(next, immediate)
  if (!settingsOpen.value) utools.subInputFocus()
}

function applyCategory(value: string | null) {
  feedback.value = ''
  if (value === null) {
    const edit = clearCategory(search.query.value)
    if (edit.error) {
      feedback.value = edit.error
      return
    }
    updateQuery(edit.query, true)
    return
  }
  const separator = value.indexOf(':')
  const key = value.slice(0, separator) as FilterKey
  applyFilter(key, value.slice(separator + 1))
}

function applyFilter(key: FilterKey, value: string | null) {
  feedback.value = ''
  let next = search.query.value
  if (key === 'folder' || key === 'file' || key === 'type') {
    next = clearCategory(next).query
  }
  const edit = editFilter(next, key, value)
  if (edit.error) {
    feedback.value = edit.error
    return
  }
  updateQuery(edit.query, true)
}

function currentQuery(): SavedQuery {
  return {
    text: search.query.value,
    scope: search.scope.value,
    path: search.path.value,
  }
}

function applySavedFilter(filter: SavedFilter) {
  feedback.value = ''
  if (filter.scope === 'folder' && filter.path) {
    applyFolderScope(filter.path, displayNameFor(filter.path))
    search.setQuery(queryWithoutFolderPrefix(filter.text, filter.path), true)
  } else {
    folderScope.value = null
    search.setScope('computer', null, null)
    search.setQuery(filter.text, true)
  }
  if (!settingsOpen.value) utools.subInputFocus()
}

function saveCurrentFilter(name: string) {
  const query = currentQuery()
  const saved = savedFilters.save(name.trim() || savedFilterName(query.text), query)
  feedback.value = `已保存查询「${saved.name}」`
}

function renameSavedFilter(filter: SavedFilter, name: string) {
  savedFilters.rename(filter.id, name)
  feedback.value = `已重命名为「${name}」`
}

function updateSavedFilter(filter: SavedFilter) {
  savedFilters.update(filter.id, currentQuery())
  feedback.value = `已将「${filter.name}」更新为当前查询`
}

function removeSavedFilter(filter: SavedFilter) {
  savedFilters.remove(filter.id)
  feedback.value = `已删除筛选「${filter.name}」`
}

function exitFolderScope() {
  resetWindowScope()
  updateQuery('', true)
  feedback.value = '已退出文件夹搜索'
}

async function openHit(target: Hit) {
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
  if (!paths.length) return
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
function searchBelowFolder(hit: Hit) {
  const folder = hit.isDir ? hit.path : parentPath(hit.path)
  previousFolderScope = folderScope.value
  applyFolderScope(folder, displayNameFor(folder))
  search.setQuery('*', true)
  void nextTick(refreshScopePlaceholder)
  feedback.value = `已切换到「${displayNameFor(folder)}」内搜索`
}

function goBackToPreviousScope() {
  if (!previousFolderScope) return
  const previous = previousFolderScope
  previousFolderScope = null
  folderScope.value = previous
  search.setScope('folder', previous.path, null)
  updateQuery('', true)
  void nextTick(refreshScopePlaceholder)
  feedback.value = `已返回「${previous.displayName}」内搜索`
}

function runContextAction(action: string, hit: Hit) {
  if (action === 'open') void openHit(hit)
  else if (action === 'reveal') void reveal(hit)
  else if (action === 'copyPath') copyPath(hit)
  else if (action === 'copyFile') copyFile(hit)
  else if (action === 'copyName') copyName(hit)
  else if (action === 'copyParent') copyParent(hit)
  else if (action === 'searchBelow') searchBelowFolder(hit)
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (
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
    !search.busy.value &&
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
    goBackToPreviousScope()
  } else if (event.key === 'F5') {
    event.preventDefault()
    search.retry()
  }
}

function saveSidebarWidth(value: number) {
  sidebarWidth.value = snapSidebarWidth(value)
  if (sidebarWidth.value >= sidebarCollapseWidth) {
    localStorage.setItem('sidebarWidth', String(sidebarWidth.value))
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
  sidebarWidth.value = snapSidebarWidth(sidebarWidth.value)
  sidebarDragging.value = false
  sidebarDrag = null
  document.removeEventListener('pointermove', onSidebarPointerMove)
  document.removeEventListener('pointerup', finishSidebarDrag)
  document.removeEventListener('pointercancel', finishSidebarDrag)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  if (sidebarWidth.value >= sidebarCollapseWidth) {
    localStorage.setItem('sidebarWidth', String(sidebarWidth.value))
  }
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
  utools.onPluginEnter((action) => {
    const enteredSession = ++session
    featureMode.value = action.code === 'arke-dialog-switch' ? 'dialog-switch' : 'search'
    searchReady.value = false
    search.leave()
    dialogSwitch.value?.leave()
    utools.removeSubInput()
    applyTheme()
    settingsOpen.value = !connection.configured.value
    feedback.value = ''
    hostError.value = ''
    const isWindow = action.type === 'window' && action.code === 'arke-window-search'
    if (isWindow) {
      windowSearch.value = true
      folderResolving.value = true
      windowDirectory.value = null
      folderError.value = ''
      windowLastPayload = action.payload as MatchWindow
      folderScope.value = null
      handwrittenScopeActive = false
      search.setScope('folder', null, null)
      search.setQuery('')
      attachInput(windowPlaceholder.value)
      void connection.enter().then(async () => {
        if (enteredSession !== session) return
        if (!connection.configured.value) {
          folderResolving.value = false
          settingsOpen.value = true
          return
        }
        void resolveWindowDirectory(action.payload as MatchWindow)
      })
      return
    }
    const isFolderFiles = action.type === 'files' && action.code === 'arke-folder-search'
    if (isFolderFiles) {
      const files = action.payload as MatchFile[]
      const target = files.find((file) => file.isDirectory)?.path ?? files[0]?.path
      if (!target) {
        featureMode.value = 'search'
        void connection.enter().then(async () => {
          if (enteredSession !== session) return
          if (connection.configured.value) {
            await nextTick()
            if (enteredSession === session) activateSearch()
          } else settingsOpen.value = true
        })
        return
      }
      windowSearch.value = false
      folderResolving.value = false
      windowDirectory.value = null
      handwrittenScopeActive = false
      applyFolderScope(normalizeFolderPath(target), displayNameFor(normalizeFolderPath(target)))
      searchReady.value = connection.configured.value
      attachInput(windowPlaceholder.value)
      void connection.enter().then(async () => {
        if (enteredSession !== session) return
        if (!connection.configured.value) {
          searchReady.value = false
          settingsOpen.value = true
          return
        }
        searchReady.value = true
        if (search.query.value.trim()) search.setQuery(search.query.value, true)
        else search.setQuery('*', true)
      })
      return
    }
    windowSearch.value = false
    folderResolving.value = false
    windowDirectory.value = null
    void connection.enter().then(async () => {
      if (enteredSession !== session) return
      if (featureMode.value === 'dialog-switch') {
        if (connection.configured.value) {
          await nextTick()
          if (enteredSession === session) dialogSwitch.value?.start()
        } else settingsOpen.value = true
      } else if (connection.configured.value && !settingsOpen.value) {
        void activateSearch()
        void connectAndSearch()
      } else if (connection.connectionState.value === 'success') closeSettings()
    })
  })
  utools.onPluginOut(() => {
    session += 1
    search.leave()
    resetWindowScope()
    dialogSwitch.value?.leave()
    connection.leave()
    settingsOpen.value = true
    utools.removeSubInput()
  })
  void connection.enter()
})

onBeforeUnmount(() => {
  finishSidebarDrag()
  window.removeEventListener('resize', onViewportResize)
  session += 1
  search.leave()
  resetWindowScope()
  dialogSwitch.value?.leave()
  connection.leave()
  themeQuery.removeEventListener('change', onSystemThemeChange)
  utools.removeSubInput()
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
        :scope="search.scope.value"
        :folder-name="folderScope?.displayName ?? ''"
        :saved-filters="savedFilters.filters.value"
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
        :hits="search.hits.value"
        :selected-index="search.selectedIndex.value"
        :phase="search.phase.value"
        :error-message="search.error.value ? connection.errorMessages[search.error.value] : null"
        :preview-open="previewOpen"
        :loading-more="search.loadingMore.value"
        :load-more-error="
          search.loadMoreError.value ? connection.errorMessages[search.loadMoreError.value] : null
        "
        :incomplete="search.incomplete.value"
        @select="search.select"
        @open="openHit"
        @retry="search.retry"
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
        <button v-if="folderError" class="window-action" type="button" @click="chooseWindowFolder">
          选择文件夹
        </button>
        <button
          v-if="folderError"
          class="window-action secondary"
          type="button"
          @click="resolveWindowDirectory(windowLastPayload as MatchWindow)"
        >
          重试
        </button>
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
        <span class="result-summary" :title="resultSummaryTitle">{{ resultSummaryText }}</span>
        <span v-if="folderError" class="window-error" role="status">{{ folderError }}</span>
        <span v-else-if="folderScope" class="window-scope">
          {{ folderScope.displayName }} 内搜索
        </span>
      </div>
      <div class="footer-right">
        <span v-if="hostError || feedback" :class="{ error: hostError }" role="status">{{
          hostError || feedback
        }}</span>
        <span
          v-else-if="
            search.elapsed.value !== null &&
            (search.phase.value === 'ready' || search.phase.value === 'empty')
          "
          >用时 {{ search.elapsed.value }} ms</span
        >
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
      :theme="theme"
      :theme-options="themeOptions"
      @choose="choose"
      @check="connection.check"
      @theme="theme = $event"
      @close="closeSettings"
    />
  </div>
</template>
