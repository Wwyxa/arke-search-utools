import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type {
  ArkeErrorCode,
  ArkeServices,
  Hit,
  PreviewData,
  ServiceResult,
} from '../../shared/contracts'

export type PreviewPhase = 'idle' | 'loading' | 'ready' | 'error'

export function usePreview(
  services: ArkeServices,
  enabled: Ref<boolean>,
  hits: Ref<Hit[]>,
  selectedIndex: Ref<number>,
  searchId: Ref<number | null>,
) {
  const phase = ref<PreviewPhase>('idle')
  const data = ref<PreviewData | null>(null)
  const objectUrl = ref('')
  const error = ref<ArkeErrorCode | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  let requestId = 0
  let activeRequest: number | null = null

  function clearObjectUrl() {
    if (objectUrl.value) URL.revokeObjectURL(objectUrl.value)
    objectUrl.value = ''
  }

  function cancel() {
    revision += 1
    if (timer) clearTimeout(timer)
    timer = undefined
    if (activeRequest !== null) services.cancelPreview(activeRequest)
    activeRequest = null
    clearObjectUrl()
    data.value = null
    error.value = null
  }

  async function load(hit: Hit, batchId: number, index: number, currentRevision: number) {
    const id = ++requestId
    activeRequest = id
    const result = await services
      .preview(id, batchId, index)
      .catch((): ServiceResult<PreviewData> => ({
        status: 'error',
        code: 'process',
      }))
    if (
      currentRevision !== revision ||
      !enabled.value ||
      batchId !== searchId.value ||
      index !== selectedIndex.value ||
      hits.value[index] !== hit
    ) {
      return
    }
    activeRequest = null
    if (result.status === 'ok') {
      data.value = result.data
      phase.value = 'ready'
      if (result.data.kind === 'image') {
        objectUrl.value = URL.createObjectURL(new Blob([result.data.data], { type: 'image/png' }))
        data.value = { ...result.data, data: new ArrayBuffer(0) }
      } else if (result.data.kind === 'media') {
        objectUrl.value = URL.createObjectURL(
          new Blob([result.data.data], { type: result.data.mime }),
        )
        // The Blob owns the bytes after URL creation; do not retain a second copy.
        data.value = { ...result.data, data: new ArrayBuffer(0) }
      }
    } else if (result.status === 'error') {
      phase.value = 'error'
      error.value = result.code
    }
  }

  function schedule(immediate = false) {
    cancel()
    const hit = hits.value[selectedIndex.value]
    const batchId = searchId.value
    const index = selectedIndex.value
    if (!enabled.value || !hit || batchId === null) {
      phase.value = 'idle'
      return
    }
    if (
      phase.value === 'ready' &&
      data.value?.kind !== 'info' &&
      data.value?.hit.path === hit.path
    ) {
      return
    }
    phase.value = 'loading'
    const currentRevision = revision
    if (immediate) void load(hit, batchId, index, currentRevision)
    else timer = setTimeout(() => void load(hit, batchId, index, currentRevision), 120)
  }

  watch([enabled, hits, selectedIndex, searchId], () => schedule(), { immediate: true })
  onScopeDispose(cancel)

  return { phase, data, objectUrl, error, retry: () => schedule(true), cancel }
}
