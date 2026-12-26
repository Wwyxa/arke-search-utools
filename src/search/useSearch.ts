import { computed, ref, type Ref } from 'vue'
import type {
  ArkeErrorCode,
  ArkeServices,
  Hit,
  SearchData,
  SearchKind,
  SearchRequestOptions,
  SearchScope,
  ServiceResult,
} from '../../shared/contracts'
import { appendHits, SEARCH_MAX_LIMIT, SEARCH_PAGE_SIZE, validateQuery } from '../../shared/query'

export type ResultPhase = 'idle' | 'ready' | 'empty' | 'error'
export type SearchPhase = ResultPhase | 'waiting' | 'loading'

export function useSearch(services: ArkeServices, enabled: Ref<boolean>) {
  const query = ref('')
  const displayPhase = ref<ResultPhase>('idle')
  const pending = ref<'waiting' | 'loading' | null>(null)
  const phase = computed<SearchPhase>(() => pending.value ?? displayPhase.value)
  const displayedHits = ref<Hit[]>([])
  const displayedQuery = ref('')
  const selectedIndex = ref(0)
  const searchId = ref<number | null>(null)
  // 等待新结果时保留画面，只有有效批次的命中可以操作或预览。
  const hits = computed(() => (searchId.value === null ? [] : displayedHits.value))
  const error = ref<ArkeErrorCode | null>(null)
  const folderError = ref('')
  const elapsed = ref<number | null>(null)
  const loadingMore = ref(false)
  const loadMoreError = ref<ArkeErrorCode | null>(null)
  const scope = ref<SearchScope>('computer')
  const path = ref<string | null>(null)
  const kind = ref<SearchKind | null>(null)
  const resultMore = ref(false)
  const resultTotal = ref<number | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  let session = 0
  let requestId = 0
  let activeRequest: number | null = null
  let revision = 0
  const currentLimit = ref(SEARCH_PAGE_SIZE)
  const effectiveQuery = computed(() => query.value.trim() || (path.value || kind.value ? '*' : ''))

  const selected = computed(() => hits.value[selectedIndex.value] ?? null)
  const busy = computed(() => pending.value !== null || loadingMore.value)
  const hasMore = computed(
    () =>
      resultMore.value &&
      currentLimit.value < SEARCH_MAX_LIMIT &&
      displayedHits.value.length > 0 &&
      displayedHits.value.length < SEARCH_MAX_LIMIT,
  )
  const incomplete = computed(() => resultMore.value)
  const resultSummary = computed(() => {
    const count = displayedHits.value.length
    const total = resultTotal.value
    // 扩容合并保留旧行，最新一次返回的总数可能小于已显示条数。
    if (total !== null && total >= count)
      return `已显示 ${count} / ${total.toLocaleString('zh-CN')} 条`
    if (displayPhase.value === 'ready' || displayPhase.value === 'empty') {
      return `已显示 ${count} 条 · 总数未知`
    }
    return `已显示 ${count} 条`
  })

  const cancel = () => {
    revision += 1
    if (timer) clearTimeout(timer)
    timer = undefined
    const requestToCancel = activeRequest ?? searchId.value
    if (requestToCancel !== null) services.cancelSearch(requestToCancel)
    activeRequest = null
    pending.value = null
    searchId.value = null
    loadingMore.value = false
    loadMoreError.value = null
  }

  const resetResults = (code: ArkeErrorCode | null = null) => {
    displayedHits.value = []
    displayedQuery.value = ''
    selectedIndex.value = 0
    elapsed.value = null
    error.value = code
    folderError.value = ''
    displayPhase.value = code ? 'error' : 'idle'
    resultMore.value = false
    resultTotal.value = null
    currentLimit.value = SEARCH_PAGE_SIZE
  }

  const stop = () => {
    cancel()
    resetResults()
  }

  const leave = () => {
    session += 1
    stop()
    enabled.value = false
    query.value = ''
    scope.value = 'computer'
    path.value = null
    kind.value = null
  }

  const run = async (requestedLimit = SEARCH_PAGE_SIZE, loadMoreRequest = false) => {
    const currentRevision = revision
    const text = effectiveQuery.value
    const currentSession = session
    const id = ++requestId
    activeRequest = id
    loadMoreError.value = null
    if (loadMoreRequest) loadingMore.value = true
    else pending.value = 'loading'
    const started = performance.now()
    const searchOptions: SearchRequestOptions = { scope: scope.value, limit: requestedLimit }
    if (loadMoreRequest && searchId.value !== null) searchOptions.extendSearchId = searchId.value
    if (path.value) searchOptions.path = path.value
    if (kind.value) searchOptions.kind = kind.value
    const result = await services
      .search(id, text, searchOptions)
      .catch((): ServiceResult<SearchData> => ({ status: 'error', code: 'process' }))
    if (currentRevision !== revision || currentSession !== session) return
    activeRequest = null
    pending.value = null
    loadingMore.value = false
    if (result.status === 'cancelled') {
      if (!loadMoreRequest) resetResults()
      return
    }
    if (result.status === 'error') {
      if (loadMoreRequest) loadMoreError.value = result.code
      else resetResults(result.code)
      return
    }

    const data = result.data
    currentLimit.value = requestedLimit
    resultMore.value =
      data.more || (data.legacyStats === true && data.hits.length >= requestedLimit)
    resultTotal.value = data.total
    error.value = null
    folderError.value = ''
    if (loadMoreRequest) {
      displayedHits.value = appendHits(displayedHits.value, data.hits)
    } else {
      const previousPath = displayedHits.value[selectedIndex.value]?.path
      selectedIndex.value = Math.max(
        0,
        data.hits.findIndex((hit) => hit.path === previousPath),
      )
      displayedHits.value = data.hits
      displayedQuery.value = text
      searchId.value = id
      elapsed.value = Math.round(performance.now() - started)
    }
    displayPhase.value = displayedHits.value.length > 0 ? 'ready' : 'empty'
  }

  const setScope = (
    nextScope: SearchScope,
    nextPath: string | null,
    nextKind: SearchKind | null,
  ) => {
    if (scope.value === nextScope && path.value === nextPath && kind.value === nextKind) return
    scope.value = nextScope
    path.value = nextPath
    kind.value = nextKind
    cancel()
  }

  const setQuery = (text: string, immediate = false, force = false) => {
    if (!enabled.value) return
    if (!force && text === query.value && (busy.value || searchId.value !== null)) return
    cancel()
    query.value = text
    if (scope.value === 'folder' && !path.value) return
    if (!effectiveQuery.value) return resetResults()
    const queryError = validateQuery(effectiveQuery.value, scope.value === 'folder')
    if (queryError) return resetResults(queryError)
    if (immediate || !text.trim()) {
      void run()
    } else {
      pending.value = 'waiting'
      timer = setTimeout(() => void run(), 150)
    }
  }

  const retry = () => setQuery(query.value, true, true)

  const loadMore = async () => {
    if (!enabled.value || busy.value || !hasMore.value || searchId.value === null) return
    await run(Math.min(currentLimit.value * 2, SEARCH_MAX_LIMIT), true)
  }

  const select = (index: number) => {
    if (searchId.value !== null && index >= 0 && index < hits.value.length)
      selectedIndex.value = index
  }

  const move = (delta: number) => {
    if (!hits.value.length) return
    select((selectedIndex.value + delta + hits.value.length) % hits.value.length)
  }

  return {
    query,
    phase,
    displayPhase,
    displayedHits,
    displayedQuery,
    hits,
    selected,
    selectedIndex,
    searchId,
    error,
    folderError,
    elapsed,
    busy,
    hasMore,
    loadingMore,
    loadMoreError,
    incomplete,
    resultSummary,
    scope,
    path,
    kind,
    setQuery,
    setScope,
    retry,
    loadMore,
    select,
    move,
    stop,
    leave,
  }
}
