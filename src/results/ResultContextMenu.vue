<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { lockSidebarResize } from './menuOpen'
import type { Hit } from '../../shared/contracts'

export type ContextAction =
  'open' | 'reveal' | 'copyPath' | 'copyFile' | 'copyName' | 'copyParent' | 'searchBelow'

const props = defineProps<{ hit: Hit; x: number; y: number }>()
const emit = defineEmits<{ action: [action: ContextAction]; close: [] }>()
const revealLabel = computed(() => (props.hit.isDir ? '打开文件夹' : '打开所在文件夹'))
const searchBelowVisible = computed(() => props.hit.isDir)
const menu = ref<HTMLElement | null>(null)
const left = ref(props.x)
const top = ref(props.y)

const items: Array<{ action: ContextAction; label: string; shortcut?: string; icon: string }> = [
  {
    action: 'open',
    label: '打开',
    shortcut: 'Enter',
    icon: 'M4 4h7v7H4zm9 9h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z',
  },
  { action: 'reveal', label: '文件管理器', shortcut: 'Ctrl+Enter', icon: 'M3 6h7l2 2h9v11H3z' },
  {
    action: 'copyPath',
    label: '复制完整路径',
    shortcut: 'Ctrl+Shift+C',
    icon: 'M8 4h10v16H8M3 8h7m-7 4h7m-7 4h7',
  },
  { action: 'copyFile', label: '复制文件', shortcut: 'Ctrl+C', icon: 'M7 7h10v13H7zM4 3h10v4H4z' },
  { action: 'copyName', label: '复制文件名', icon: 'M5 4h14v16H5zm4 4h6m-6 4h6m-6 4h4' },
  { action: 'copyParent', label: '复制上级目录', icon: 'M3 7h7l2 2h9v10H3zm9 10v-6m-3 3 3-3 3 3' },
  { action: 'searchBelow', label: '在此文件夹内搜索', icon: 'M4 6h16M4 12h16M4 18h10' },
]

function fileName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

function onPointerdown(event: PointerEvent) {
  if (!menu.value?.contains(event.target as Node)) emit('close')
}

function onKeydown(event: KeyboardEvent) {
  const buttons = [...(menu.value?.querySelectorAll<HTMLButtonElement>('.context-item') ?? [])]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopPropagation()
    const delta = event.key === 'ArrowDown' ? 1 : -1
    buttons[(index + delta + buttons.length) % buttons.length]?.focus()
  }
}

lockSidebarResize()
onMounted(async () => {
  document.addEventListener('pointerdown', onPointerdown, true)
  document.addEventListener('keydown', onKeydown, true)
  window.addEventListener('resize', close, { once: true })
  window.addEventListener('wheel', close, { passive: true, once: true })
  await nextTick()
  if (!menu.value) return
  left.value = Math.max(8, Math.min(props.x, window.innerWidth - menu.value.offsetWidth - 8))
  top.value = Math.max(8, Math.min(props.y, window.innerHeight - menu.value.offsetHeight - 8))
  menu.value.querySelector<HTMLButtonElement>('.context-item')?.focus()
})

function close() {
  emit('close')
}

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerdown, true)
  document.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', close)
  window.removeEventListener('wheel', close)
})
</script>

<template>
  <div
    ref="menu"
    class="context-menu"
    role="menu"
    aria-label="文件操作"
    :style="{ left: `${left}px`, top: `${top}px` }"
    @contextmenu.prevent
  >
    <div class="context-heading">
      <strong :title="hit.path">{{ fileName(hit.path) }}</strong>
      <span>{{ hit.isDir ? '文件夹' : '文件' }}</span>
    </div>
    <div class="context-separator"></div>
    <button
      v-for="item in items"
      v-show="item.action !== 'searchBelow' || searchBelowVisible"
      :key="item.action"
      class="context-item"
      type="button"
      role="menuitem"
      @click="emit('action', item.action)"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
      <span>{{ item.action === 'reveal' ? revealLabel : item.label }}</span>
      <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
    </button>
  </div>
</template>
