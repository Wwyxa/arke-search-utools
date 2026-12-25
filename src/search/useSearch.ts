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
import { SEARCH_MAX_LIMIT, SEARCH_PAGE_SIZE, validateQuery } from '../../shared/query'

export type SearchPhase = 'idle' | 'waiting' | 'loading' | 'ready' | 'empty' | 'error'

export function useSearch(services: ArkeServices, enabled: Ref<boolean>) {
  const query = ref('')
  const phase = ref<SearchPhase>('idle')
  const hits = ref<Hit[]>([])
  const previewHits = ref<Hit[]>([])
  const selectedIndex = ref(0)
  const searchId = ref<number | null>(null)
  const error = ref<ArkeErrorCode | null>(null)
  const elapsed = ref<number | null>(null)
  const queryCount = ref(0)
  const firstElapsed = ref<number | null>(null)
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
  let currentLimit = SEARCH_PAGE_SIZE

  const selected = computed(() => hits.value[selectedIndex.value] ?? null)
  const previewSelectedIndex = computed(() => {
    const path = selected.value?.path
    return path ? previewHits.value.findIndex((hit) => hit.path === path) : -1
  })
  const busy = computed(() => phase.value === 'waiting' || phase.value === 'loading')
  const hasMore = computed(
    () => resultMore.value && currentLimit < SEARCH_MAX_LIMIT && hits.value.length > 0,
  )
  const incomplete = computed(() => resultMore.value)

  const cancel = () => {
    revision += 1
    if (timer) clearTimeout(timer)
    timer = undefined
    const requestToCancel = activeRequest ?? searchId.value
    if (requestToCancel !== null) services.cancelSearch(requestToCancel)
    activeRequest = null
    searchId.value = null
    previewHits.value = []
    loadingMore.value = false
    loadMoreError.value = null
    resultMore.value = false
    resultTotal.value = null
  }

  const stop = () => {
    cancel()
    hits.value = []
    previewHits.value = []
    selectedIndex.value = 0
    elapsed.value = null
    error.value = null
    phase.value = 'idle'
    currentLimit = SEARCH_PAGE_SIZE
    resultMore.value = false
    resultTotal.value = null
  }

  const leave = () => {
    session += 1
    stop()
    enabled.value = false
    query.value = ''
    scope.value = 'computer'
    path.value = null
    kind.value = null
    queryCount.value = 0
    firstElapsed.value = null
  }

  const resetSelection = () => {
    hits.value = []
    previewHits.value = []
    selectedIndex.value = 0
    elapsed.value = null
    error.value = null
    currentLimit = SEARCH_PAGE_SIZE
    resultMore.value = false
    resultTotal.value = null
  }

  const run = async (
    text: string,
    currentRevision: number,
    requestedLimit = SEARCH_PAGE_SIZE,
    loadMoreRequest = false,
  ) => {
    const queryError = validateQuery(text)
    if (queryError) {
      error.value = queryError
      phase.value = 'error'
      return
    }
    const currentSession = session
    const id = ++requestId
    activeRequest = id
    loadMoreError.value = null
    if (loadMoreRequest) {
      loadingMore.value = true
    } else {
      phase.value = 'loading'
      error.value = null
      resultMore.value = false
      resultTotal.value = null
    }
    const started = performance.now()
    const searchOptions: SearchRequestOptions = { scope: scope.value, limit: requestedLimit }
    if (path.value) searchOptions.path = path.value
    if (kind.value) searchOptions.kind = kind.value
    const result = await services
      .search(id, text, searchOptions)
      .catch((): ServiceResult<SearchData> => ({ status: 'error', code: 'process' }))
    if (currentRevision !== revision || currentSession !== session) return
    activeRequest = null
    loadingMore.value = false
    if (result.status === 'ok') {
      const data = result.data
      previewHits.value = data.hits
      currentLimit = requestedLimit
      resultMore.value =
        data.more || (data.legacyStats !== undefined && data.hits.length >= requestedLimit)
      resultTotal.value = data.total
      if (loadMoreRequest) {
        const seen = new Set(hits.value.map((hit) => hit.path))
        const remaining = Math.max(0, SEARCH_MAX_LIMIT - hits.value.length)
        const additions = data.hits
          .filter((hit) => {
            if (seen.has(hit.path)) return false
            seen.add(hit.path)
            return true
          })
          .slice(0, remaining)
        hits.value = [...hits.value, ...additions]
        selectedIndex.value = Math.min(selectedIndex.value, Math.max(0, hits.value.length - 1))
      } else {
        hits.value = data.hits
        selectedIndex.value = 0
        searchId.value = id
        elapsed.value = Math.round(performance.now() - started)
        firstElapsed.value ??= elapsed.value
        queryCount.value += 1
      }
      phase.value = hits.value.length > 0 ? 'ready' : 'empty'
    } else if (result.status === 'error') {
      if (loadMoreRequest) {
        loadMoreError.value = result.code
      } else {
        resetSelection()
        searchId.value = null
        error.value = result.code
        phase.value = 'error'
      }
    }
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
    resetSelection()
  }

  const setQuery = (text: string, immediate = false) => {
    if (!enabled.value) return
    query.value = text
    cancel()
    resetSelection()
    const trimmed = text.trim()
    if (!trimmed) {
      phase.value = 'idle'
      return
    }
    if (scope.value === 'folder' && !path.value) {
      phase.value = 'idle'
      return
    }
    if (validateQuery(trimmed)) {
      void run(trimmed, revision)
      return
    }
    phase.value = 'waiting'
    if (immediate) {
      void run(trimmed, revision)
    } else {
      timer = setTimeout(() => void run(trimmed, revision), 150)
    }
  }

  const retry = () => setQuery(query.value, true)

  const loadMore = async () => {
    if (!enabled.value || busy.value || loadingMore.value || !hasMore.value) return
    await run(query.value, revision, Math.min(currentLimit * 2, SEARCH_MAX_LIMIT), true)
  }

  const select = (index: number) => {
    if (!busy.value && index >= 0 && index < hits.value.length) selectedIndex.value = index
  }

  const move = (delta: number) => {
    if (!hits.value.length) return
    select((selectedIndex.value + delta + hits.value.length) % hits.value.length)
  }

  const start = () => {
    session += 1
    cancel()
    phase.value = 'idle'
    setQuery(query.value, true)
  }

  return {
    query,
    phase,
    hits,
    previewHits,
    selected,
    selectedIndex,
    previewSelectedIndex,
    searchId,
    error,
    elapsed,
    queryCount,
    firstElapsed,
    busy,
    hasMore,
    loadingMore,
    loadMoreError,
    incomplete,
    scope,
    path,
    kind,
    total: resultTotal,
    setQuery,
    setScope,
    retry,
    loadMore,
    select,
    move,
    start,
    stop,
    leave,
  }
}
