<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, toRef } from 'vue'
import { useDialogDirectorySwitch } from './useDialogDirectorySwitch'
import { errorMessages } from '../settings/useConnection'

const props = defineProps<{ configured: boolean }>()
const emit = defineEmits<{ settings: [] }>()
const directory = useDialogDirectorySwitch(window.services, toRef(props, 'configured'))
const message = computed(() => {
  const code = directory.actionError.value ?? directory.error.value
  if (code === 'unavailable') return 'Arke 暂不可用，请确认主程序正在运行后重试。'
  return code ? errorMessages[code] : ''
})

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    directory.move(1)
    void nextTick(revealSelected)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    directory.move(-1)
    void nextTick(revealSelected)
  } else if (event.key === 'Enter' && directory.selected.value) {
    event.preventDefault()
    void directory.switchSelected()
  } else if (event.ctrlKey && event.key.toLowerCase() === 'c') {
    event.preventDefault()
    directory.copySelected()
  }
}

function revealSelected() {
  const element = document.querySelector<HTMLElement>('.dialog-folder-row.selected')
  element?.scrollIntoView({ block: 'nearest' })
}

onBeforeUnmount(directory.leave)
defineExpose({ start: directory.start, leave: directory.leave })
</script>

<template>
  <main class="dialog-switch" @keydown="onKeydown">
    <header class="dialog-switch-header">
      <div>
        <h1>切换文件对话框目录</h1>
        <p>选择 Arke 已打开的文件夹，回车后切回原文件对话框。</p>
      </div>
      <button
        class="text-button"
        type="button"
        :disabled="directory.phase.value === 'loading'"
        @click="directory.load()"
      >
        刷新
      </button>
    </header>

    <section class="dialog-switch-list" aria-label="Arke 已打开的文件夹">
      <div v-if="directory.phase.value === 'loading'" class="dialog-switch-state">
        <span class="spinner" aria-hidden="true"></span>
        <span>正在读取 Arke 打开的文件夹…</span>
      </div>
      <div v-else-if="directory.phase.value === 'idle'" class="dialog-switch-state">
        <h2>尚未配置 Arke</h2>
        <p>请先选择 Arke 程序，再使用目录切换功能。</p>
        <button class="primary-button" type="button" @click="emit('settings')">选择 Arke</button>
      </div>
      <div v-else-if="directory.phase.value === 'error'" class="dialog-switch-state error">
        <h2>无法读取 Arke 文件夹</h2>
        <p>{{ message }}</p>
        <button class="primary-button" type="button" @click="directory.load()">重试</button>
      </div>
      <div v-else-if="directory.visibleFolders.value.length === 0" class="dialog-switch-state">
        <h2>
          {{
            directory.folders.value.length === 0
              ? 'Arke 当前没有可切换的文件夹'
              : '没有匹配的文件夹'
          }}
        </h2>
        <p v-if="directory.folders.value.length === 0">请在 Arke 中打开至少一个文件夹后重试。</p>
        <p v-else>可以缩短筛选关键词，或清空输入查看全部。</p>
      </div>
      <div v-else class="dialog-folder-rows">
        <button
          v-for="(folder, index) in directory.visibleFolders.value"
          :key="folder.path"
          type="button"
          class="dialog-folder-row"
          :class="{ selected: directory.selectedIndex.value === index }"
          @click="directory.select(index)"
          @dblclick="directory.switchSelected()"
        >
          <span class="dialog-folder-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
          </span>
          <span class="dialog-folder-text">
            <span class="dialog-folder-name">{{
              folder.path.split(/[\\/]/).filter(Boolean).at(-1) || folder.path
            }}</span>
            <span class="dialog-folder-path">{{ folder.path }}</span>
          </span>
          <span v-if="folder.active" class="current-badge">当前</span>
        </button>
      </div>
    </section>

    <footer class="dialog-switch-footer">
      <span v-if="message" class="error" role="status">{{ message }}</span>
      <span v-else-if="directory.feedback.value" role="status">{{ directory.feedback.value }}</span>
      <span v-else
        >{{ directory.visibleFolders.value.length }} 个文件夹 · ↑↓ 选择 · Enter 切换 · Ctrl+C
        复制</span
      >
      <div class="dialog-switch-actions">
        <button
          class="text-button"
          type="button"
          :disabled="!directory.selected.value"
          @click="directory.copySelected()"
        >
          复制路径
        </button>
        <button
          class="primary-button"
          type="button"
          :disabled="!directory.selected.value || directory.switching.value"
          @click="directory.switchSelected()"
        >
          {{ directory.switching.value ? '正在切换…' : '切换目录' }}
        </button>
      </div>
    </footer>
  </main>
</template>
