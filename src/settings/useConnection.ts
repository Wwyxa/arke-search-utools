import { computed, ref } from 'vue'
import type {
  ArkeErrorCode,
  ArkeServices,
  ServiceResult,
  SettingsData,
} from '../../shared/contracts'

export type ConnectionState = 'idle' | 'loading' | 'success' | 'error'

export const errorMessages: Record<ArkeErrorCode, string> = {
  configuration: 'Arke 程序配置不可用，请重新选择程序。',
  process: '无法启动 Arke，请检查程序路径和权限后重试。',
  invalid_query: '查询内容无效，请检查输入。',
  content_unsupported: '当前 Arke 接口无法搜索文件内容，请移除 content: 条件。',
  incompatible: 'Arke 版本或接口不兼容，请核对程序路径和版本。',
  unavailable: 'Arke 暂不可用，请检查主程序是否运行、全电脑搜索是否开启以及首次索引是否完成。',
  timeout: 'Arke 响应超时，请稍后重试。',
  output_limit: 'Arke 返回内容超出限制，请缩小查询范围。',
  protocol: 'Arke 返回的数据无法识别，请核对版本后重试。',
  switch_failed: '无法切换文件对话框目录，请确认对话框仍处于焦点状态后重试。',
  directory_missing: '目标文件夹不存在或已移动，请重新选择文件夹。',
  window_unavailable: '无法确定来源窗口所在的文件夹，请选择文件夹或重试。',
}

export function useConnection(services: ArkeServices) {
  const settings = ref<SettingsData>({ arkePath: null })
  const settingsLoading = ref(true)
  const settingsError = ref<ArkeErrorCode | null>(null)
  const choosing = ref(false)
  const checking = ref(false)
  const connectionState = ref<ConnectionState>('idle')
  const connectionError = ref<ArkeErrorCode | null>(null)
  const configured = computed(() => settings.value.arkePath !== null)

  let session = 0
  let nextRequestId = 1
  let activeRequestId: number | null = null

  const cancelActive = () => {
    if (activeRequestId !== null) services.cancelCheck(activeRequestId)
    activeRequestId = null
    checking.value = false
  }

  const cancel = () => {
    cancelActive()
    connectionState.value = 'idle'
    connectionError.value = null
  }

  const enter = async () => {
    session += 1
    const currentSession = session
    cancelActive()
    settingsLoading.value = true
    settingsError.value = null
    connectionState.value = 'idle'
    connectionError.value = null

    const result = await services.getSettings().catch((): ServiceResult<SettingsData> => ({
      status: 'error',
      code: 'configuration',
    }))
    if (currentSession !== session) return
    settingsLoading.value = false
    if (result.status === 'ok') {
      settings.value = result.data
      settingsError.value = null
      if (!result.data.arkePath) {
        const discovered = await services.discoverArke().catch((): ServiceResult<SettingsData> => ({
          status: 'error',
          code: 'configuration',
        }))
        if (currentSession !== session) return
        if (discovered.status === 'ok') settings.value = discovered.data
        else if (discovered.status === 'error') settingsError.value = discovered.code
      }
    } else if (result.status === 'error') {
      settings.value = { arkePath: null }
      settingsError.value = result.code
    }
  }

  const leave = () => {
    session += 1
    cancelActive()
    settingsLoading.value = false
    choosing.value = false
    connectionState.value = 'idle'
    connectionError.value = null
  }

  const choose = async () => {
    if (choosing.value) return
    const currentSession = session
    cancelActive()
    choosing.value = true
    settingsError.value = null
    connectionState.value = 'idle'
    connectionError.value = null

    const result = await services.chooseArke().catch((): ServiceResult<SettingsData> => ({
      status: 'error',
      code: 'configuration',
    }))
    if (currentSession !== session) return
    choosing.value = false
    if (result.status === 'ok') {
      settings.value = result.data
      settingsError.value = null
    } else if (result.status === 'error') {
      settingsError.value = result.code
    }
  }

  const check = async () => {
    if (checking.value || !configured.value) return
    const currentSession = session
    const requestId = nextRequestId++
    activeRequestId = requestId
    checking.value = true
    connectionState.value = 'loading'
    connectionError.value = null

    const result = await services.checkConnection(requestId).catch((): ServiceResult<null> => ({
      status: 'error',
      code: 'process',
    }))
    if (currentSession !== session || activeRequestId !== requestId) return
    activeRequestId = null
    checking.value = false
    if (result.status === 'ok') {
      connectionState.value = 'success'
    } else if (result.status === 'error') {
      connectionState.value = 'error'
      connectionError.value = result.code
    } else {
      connectionState.value = 'idle'
    }
  }

  return {
    settings,
    settingsLoading,
    settingsError,
    choosing,
    checking,
    connectionState,
    connectionError,
    configured,
    errorMessages,
    enter,
    leave,
    cancel,
    choose,
    check,
  }
}
