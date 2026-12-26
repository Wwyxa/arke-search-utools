import { computed, ref } from 'vue'
import type { ArkeServices, MatchWindow, SearchKind } from '../../shared/contracts'
import type { SavedQuery } from '../../shared/preferences'
import {
  hasFolderPrefix,
  isAbsoluteFolderPath,
  isNetworkPath,
  normalizeFolderPath,
  parseHandwrittenScope,
} from '../../shared/query'
import { fileName } from '../results/paths'
import { errorMessages } from '../settings/useConnection'
import { isCategory, parseFilters } from './filters'
import { useSearch } from './useSearch'
import type {} from '../host'

type InputHost = Pick<typeof utools, 'setSubInput' | 'setSubInputValue' | 'subInputFocus'>

export function useSearchInput(services: ArkeServices, host: InputHost) {
  const enabled = ref(false)
  const search = useSearch(services, enabled)
  const { folderError } = search
  const hostError = ref('')
  const folderName = computed(() => (search.path.value ? fileName(search.path.value) : ''))
  const confirmed = computed(
    () => enabled.value && (search.scope.value === 'computer' || !!search.path.value),
  )
  const history: (string | null)[] = []
  let raw = ''
  let source: MatchWindow | null = null
  let handwritten = false
  let revision = 0
  let binding = 0
  let syncing = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function invalidate() {
    revision++
    clearTimeout(timer)
  }

  function failFolder(message: string) {
    search.stop()
    folderError.value = message
  }

  function suspend() {
    invalidate()
    binding++
    enabled.value = false
    search.stop()
  }

  function leave() {
    invalidate()
    binding++
    search.leave()
    history.length = 0
    raw = ''
    source = null
    handwritten = false
    hostError.value = ''
  }

  function write(text: string) {
    syncing = true
    const accepted = host.setSubInputValue(text)
    syncing = false
    hostError.value = accepted ? '' : '搜索输入框更新失败，请重试。'
    if (accepted) raw = text
    return accepted
  }

  function attach(text = raw, path = handwritten ? null : search.path.value, resolving = !!source) {
    const current = binding + 1
    const placeholder = resolving
      ? '正在确定窗口目录…'
      : path
        ? `"${fileName(path)}" 内搜索`
        : '搜索文件和文件夹'
    syncing = true
    const accepted = host.setSubInput(
      ({ text }) => {
        if (!syncing && current === binding && text !== raw) input(text)
      },
      placeholder,
      true,
    )
    syncing = false
    if (!accepted) {
      hostError.value = '无法启用搜索输入框，请退出后重新进入。'
      return false
    }
    binding = current
    return write(text)
  }

  function begin(entry: MatchWindow | string | null) {
    leave()
    if (typeof entry === 'string') {
      const path = normalizeFolderPath(entry)
      search.setScope('folder', isAbsoluteFolderPath(path) ? path : null, null)
    } else if (entry) {
      source = entry
      search.setScope('folder', null, null)
    }
    attach()
  }

  function submit(text: string, immediate: boolean, kind = search.kind.value) {
    if (kind && parseFilters(text).some(isCategory)) kind = null
    search.setScope(search.scope.value, search.path.value, kind)
    if (enabled.value) search.setQuery(text, immediate)
    else search.query.value = text
  }

  async function checkPath(path: string, text: string, current: number) {
    if (current !== revision) return
    if (!isNetworkPath(path)) {
      const result = await services.pathExists(path).catch(() => null)
      if (current !== revision) return
      if (result?.status !== 'ok' || !result.data) {
        return failFolder(
          result?.status === 'ok'
            ? errorMessages.directory_missing
            : '无法访问该文件夹，请检查路径或权限。',
        )
      }
    }
    search.setScope('folder', path, search.kind.value)
    submit(text, true)
  }

  function input(text: string, immediate = false) {
    raw = text
    hostError.value = ''
    if (hasFolderPrefix(text)) {
      if (!handwritten) history.push(search.path.value)
      handwritten = true
      source = null
      invalidate()
      search.setScope('folder', null, search.kind.value)
      const parsed = parseHandwrittenScope(text)
      submit(parsed?.query ?? '', true)
      if (!parsed) return failFolder('请补全文件夹路径或引号。')
      if (!enabled.value) return
      const current = revision
      if (immediate) void checkPath(parsed.path, parsed.query, current)
      else timer = setTimeout(() => void checkPath(parsed.path, parsed.query, current), 500)
      return
    }
    if (handwritten) {
      invalidate()
      handwritten = false
      history.length = 0
      search.setScope('computer', null, null)
      if (!attach()) return search.stop()
    }
    submit(text, immediate)
  }

  async function resolveFolder(choose = false) {
    if (!enabled.value || (!choose && !source)) return
    invalidate()
    const current = revision
    const result = choose
      ? await services.chooseFolder().catch(() => null)
      : await services.resolveWindowDirectory(source!).catch(() => null)
    if (current !== revision || result?.status === 'cancelled') return
    if (result?.status !== 'ok') {
      return failFolder(
        result?.status === 'error' ? errorMessages[result.code] : errorMessages.window_unavailable,
      )
    }
    const data = result.data
    if (typeof data !== 'string' && data.status !== 'ok') {
      return failFolder(
        data.status === 'error' ? errorMessages[data.code] : errorMessages.window_unavailable,
      )
    }
    const path = typeof data === 'string' ? data : data.path
    if (!attach(handwritten ? search.query.value : raw, path, false)) {
      return failFolder('无法同步目录，请重试。')
    }
    source = null
    handwritten = false
    search.setScope('folder', normalizeFolderPath(path), search.kind.value)
    submit(raw, true)
  }

  function resume(restore = false) {
    if ((restore || hostError.value) && !attach()) return
    enabled.value = true
    if (source) void resolveFolder()
    else if (handwritten) input(raw)
    else if (!confirmed.value) failFolder(errorMessages.directory_missing)
    else submit(raw, true)
  }

  function retry() {
    if (source) void resolveFolder()
    else if (handwritten) input(raw, true)
    else if (!confirmed.value) void resolveFolder(true)
    else search.retry()
  }

  function edit(text: string, kind = search.kind.value) {
    if (!confirmed.value) return false
    let next = text
    if (handwritten) {
      const original = raw.trimEnd()
      const prefix = original.slice(0, original.length - search.query.value.length).trimEnd()
      next = text ? `${prefix} ${text}` : prefix
    }
    if (!write(next)) return false
    submit(text, true, kind)
    host.subInputFocus()
    return true
  }

  function replace(
    path: string | null,
    text = '',
    kind: SearchKind | null = null,
    remember = true,
  ) {
    if (!enabled.value || !attach(text, path, false)) return false
    if (remember && path !== search.path.value && (!handwritten || search.path.value))
      history.push(search.path.value)
    invalidate()
    source = null
    handwritten = false
    search.setScope(path ? 'folder' : 'computer', path, kind)
    submit(text, true, kind)
    return true
  }

  function applySaved(filter: SavedQuery) {
    return replace(filter.path, filter.text, filter.kind)
  }

  function back() {
    if (!history.length) return false
    if (!replace(history.at(-1) ?? null, '', null, false)) return false
    history.pop()
    return true
  }

  function exit() {
    if (!replace(null, '', null, false)) return false
    history.length = 0
    return true
  }

  return {
    search,
    hostError,
    folderError,
    folderName,
    confirmed,
    begin,
    suspend,
    leave,
    resume,
    retry,
    choose: () => resolveFolder(true),
    edit,
    applySaved,
    replace,
    back,
    exit,
  }
}
