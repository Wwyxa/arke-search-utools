import { computed, ref, watch, type Ref } from 'vue'
import type {} from '../host'
import type {
  ArkeErrorCode,
  ArkeServices,
  OpenedFolder,
  ServiceResult,
} from '../../shared/contracts'

export type DialogDirectoryPhase = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export function useDialogDirectorySwitch(services: ArkeServices, configured: Ref<boolean>) {
  const folders = ref<OpenedFolder[]>([])
  const query = ref('')
  const selectedIndex = ref(0)
  const phase = ref<DialogDirectoryPhase>('idle')
  const error = ref<ArkeErrorCode | null>(null)
  const actionError = ref<ArkeErrorCode | null>(null)
  const feedback = ref('')
  const switching = ref(false)

  const visibleFolders = computed(() => {
    const keyword = query.value.trim().toLowerCase()
    if (!keyword) return folders.value
    return folders.value.filter((folder) => folder.path.toLowerCase().includes(keyword))
  })
  const selected = computed(() => visibleFolders.value[selectedIndex.value] ?? null)

  let session = 0
  let nextRequestId = 1
  let activeRequestId: number | null = null
  let loadedRequestId: number | null = null

  watch(visibleFolders, (items) => {
    selectedIndex.value = Math.max(0, Math.min(selectedIndex.value, items.length - 1))
  })

  function cancelActive() {
    const requestId = activeRequestId ?? loadedRequestId
    if (requestId !== null) services.cancelOpenedFolders(requestId)
    activeRequestId = null
    loadedRequestId = null
  }

  function attachInput() {
    const currentSession = session
    const accepted = utools.setSubInput(
      ({ text }) => {
        if (currentSession !== session) return
        query.value = text
        selectedIndex.value = 0
        actionError.value = null
        feedback.value = ''
      },
      '筛选 Arke 已打开的文件夹',
      true,
    )
    if (!accepted) actionError.value = 'switch_failed'
  }

  async function load() {
    if (!configured.value) return
    cancelActive()
    const currentSession = session
    const requestId = nextRequestId++
    activeRequestId = requestId
    phase.value = 'loading'
    error.value = null
    actionError.value = null
    feedback.value = ''

    const result = await services.getOpenedFolders(requestId).catch((): ServiceResult<never> => ({
      status: 'error',
      code: 'process',
    }))
    if (currentSession !== session || activeRequestId !== requestId) return
    activeRequestId = null
    if (result.status === 'cancelled') return
    if (result.status === 'error') {
      phase.value = 'error'
      error.value = result.code
      return
    }
    loadedRequestId = requestId
    const hadPrevious = loadedRequestId === requestId
    const previous = hadPrevious ? selected.value?.path : undefined
    folders.value = result.data.folders
    const activeIndex = result.data.folders.findIndex((folder) => folder.active)
    if (hadPrevious && previous && result.data.folders.some((folder) => folder.path === previous)) {
      selectedIndex.value = result.data.folders.findIndex((folder) => folder.path === previous)
    } else if (activeIndex >= 0) {
      selectedIndex.value = activeIndex
    } else {
      selectedIndex.value = 0
    }
    phase.value = folders.value.length === 0 ? 'empty' : 'ready'
  }

  function start() {
    session += 1
    cancelActive()
    folders.value = []
    query.value = ''
    selectedIndex.value = 0
    error.value = null
    actionError.value = null
    feedback.value = ''
    switching.value = false
    if (!configured.value) {
      phase.value = 'idle'
      return
    }
    attachInput()
    void load()
  }

  function leave() {
    session += 1
    cancelActive()
    folders.value = []
    query.value = ''
    selectedIndex.value = 0
    phase.value = 'idle'
    error.value = null
    actionError.value = null
    feedback.value = ''
    switching.value = false
    utools.removeSubInput()
  }

  function move(delta: number) {
    if (visibleFolders.value.length === 0) return
    selectedIndex.value = Math.max(
      0,
      Math.min(selectedIndex.value + delta, visibleFolders.value.length - 1),
    )
  }

  function select(index: number) {
    selectedIndex.value = Math.max(0, Math.min(index, visibleFolders.value.length - 1))
  }

  function copySelected() {
    if (!selected.value) return
    feedback.value = utools.copyText(selected.value.path) ? '已复制路径' : '复制路径失败'
    actionError.value = null
  }

  async function switchSelected() {
    const folder = selected.value
    const requestId = loadedRequestId
    if (!folder || requestId === null || switching.value) return
    const currentSession = session
    switching.value = true
    actionError.value = null
    feedback.value = ''
    const result = await services
      .switchDialogDirectory(requestId, folder.path)
      .catch((): ServiceResult<null> => ({ status: 'error', code: 'switch_failed' }))
    if (currentSession !== session) return
    switching.value = false
    if (result.status === 'ok') return
    actionError.value = result.status === 'error' ? result.code : 'switch_failed'
  }

  return {
    folders,
    visibleFolders,
    query,
    selectedIndex,
    selected,
    phase,
    error,
    actionError,
    feedback,
    switching,
    start,
    leave,
    load,
    move,
    select,
    copySelected,
    switchSelected,
  }
}
