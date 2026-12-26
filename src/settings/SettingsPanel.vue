<script setup lang="ts">
import type { ArkeErrorCode } from '../../shared/contracts'
import type { Theme, themeOptions } from '../app/theme'
import type { ConnectionState } from './useConnection'

defineProps<{
  preferenceError: string
  arkePath: string | null
  loading: boolean
  errorCode: ArkeErrorCode | null
  choosing: boolean
  checking: boolean
  connectionState: ConnectionState
  connectionError: ArkeErrorCode | null
  messages: Record<ArkeErrorCode, string>
  theme: Theme
  themeOptions: typeof themeOptions
}>()

defineEmits<{
  choose: []
  check: []
  close: []
  theme: [theme: Theme]
}>()
</script>

<template>
  <section class="settings" aria-labelledby="settings-title">
    <div class="settings-heading">
      <h2 id="settings-title">设置</h2>
      <button
        v-if="arkePath"
        class="icon-button"
        type="button"
        aria-label="关闭设置"
        @click="$emit('close')"
      >
        ×
      </button>
    </div>

    <p v-if="preferenceError" class="notice error" role="alert">{{ preferenceError }}</p>
    <section class="settings-section arke-settings" aria-labelledby="arke-title">
      <div class="section-heading">
        <h3 id="arke-title">Arke</h3>
        <span
          class="connection-badge"
          :class="{
            success: connectionState === 'success',
            error: connectionState === 'error',
            loading: checking || connectionState === 'loading',
          }"
          role="status"
          aria-live="polite"
        >
          <span v-if="checking || connectionState === 'loading'" class="spinner"></span>
          <span v-else class="status-dot"></span>
          <span v-if="loading">读取中</span>
          <span v-else-if="checking || connectionState === 'loading'">检查中</span>
          <span v-else-if="connectionState === 'success'">已连接</span>
          <span v-else-if="connectionState === 'error'">连接失败</span>
          <span v-else-if="arkePath">未检查</span>
          <span v-else>未配置</span>
        </span>
      </div>

      <div class="path-row" :class="{ empty: !arkePath && !loading }">
        <div v-if="loading" class="muted">正在读取配置…</div>
        <div v-else-if="arkePath" class="path" :title="arkePath">{{ arkePath }}</div>
        <div v-else class="muted">尚未配置程序</div>
        <button
          class="compact"
          :class="arkePath ? 'secondary' : 'primary'"
          type="button"
          :disabled="choosing"
          @click="$emit('choose')"
        >
          {{ choosing ? '正在选择…' : arkePath ? '更改' : '选择 Arke' }}
        </button>
      </div>

      <div v-if="errorCode || connectionState === 'error'" class="notice error" role="alert">
        {{
          errorCode
            ? messages[errorCode]
            : connectionError
              ? messages[connectionError]
              : '连接检查失败'
        }}
      </div>

      <div class="connection-row">
        <span class="muted">适用于 Arke 0.15.0 及以上版本</span>
        <button
          v-if="arkePath"
          class="text-button"
          type="button"
          :disabled="checking"
          @click="$emit('check')"
        >
          {{ checking ? '检查中…' : '检查连接' }}
        </button>
      </div>
    </section>

    <section class="settings-section" aria-labelledby="appearance-title">
      <div class="preference-row">
        <h3 id="appearance-title">外观</h3>
        <div class="theme-options" role="group" aria-label="界面主题">
          <button
            v-for="option in themeOptions"
            :key="option.value"
            type="button"
            :class="{ selected: theme === option.value }"
            :aria-pressed="theme === option.value"
            @click="$emit('theme', option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </section>

    <details class="settings-section">
      <summary>快捷键</summary>
      <dl class="shortcut-list">
        <div>
          <dt>选择结果</dt>
          <dd><kbd>↑</kbd> <kbd>↓</kbd></dd>
        </div>
        <div>
          <dt>打开</dt>
          <dd><kbd>Enter</kbd></dd>
        </div>
        <div>
          <dt>文件管理器</dt>
          <dd><kbd>Ctrl</kbd> + <kbd>Enter</kbd></dd>
        </div>
        <div>
          <dt>复制路径</dt>
          <dd><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd></dd>
        </div>
        <div>
          <dt>复制文件</dt>
          <dd><kbd>Ctrl</kbd> + <kbd>C</kbd></dd>
        </div>
      </dl>
      <p class="muted small">结果列表聚焦时生效；搜索使用 uTools 主窗口输入框。</p>
    </details>

    <details class="settings-section about">
      <summary>关于与隐私</summary>
      <p>
        程序路径、主题、预览开关、侧栏偏好和主动保存的筛选（含关键词与目录）仅保存在本机。不会记录搜索历史、命中或预览内容。
      </p>
      <p class="muted small">结果顺序由 Arke 决定。正文搜索仅在文件夹内可用。</p>
    </details>
  </section>
</template>
