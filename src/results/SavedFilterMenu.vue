<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { lockSidebarResize } from './menuOpen'
import type { SavedFilter } from '../search/filters'

export type SavedFilterAction = 'rename' | 'update' | 'remove'

const props = defineProps<{ filter: SavedFilter; x: number; y: number }>()
const emit = defineEmits<{
  action: [action: SavedFilterAction]
  rename: [filter: SavedFilter, name: string]
  close: []
}>()

const items: Array<{ action: SavedFilterAction; label: string; icon: string }> = [
  { action: 'rename', label: '重命名', icon: 'M4 20h4l10-10-4-4L4 16v4zM13 7l4 4' },
  {
    action: 'update',
    label: '更新为当前查询',
    icon: 'M4 6h16M4 12h10m-3-3 3 3-3 3',
  },
  { action: 'remove', label: '删除', icon: 'M5 7h14M9 7V5h6v2m-7 0v12m4-12v12' },
]

const menu = ref<HTMLElement | null>(null)
const left = ref(props.x)
const top = ref(props.y)
const renaming = ref(false)
const renameValue = ref('')
const renameInput = ref<HTMLInputElement | null>(null)

function startRename() {
  renameValue.value = props.filter.name
  renaming.value = true
  void nextTick(() => renameInput.value?.focus())
}

function commitRename() {
  const name = renameValue.value.trim()
  renaming.value = false
  if (name && name !== props.filter.name) emit('rename', props.filter, name)
  emit('close')
}

function cancelRename() {
  renaming.value = false
  emit('close')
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
    if (renaming.value) cancelRename()
    else emit('close')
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
    class="context-menu saved-filter-menu"
    role="menu"
    aria-label="已保存筛选"
    :style="{ left: `${left}px`, top: `${top}px` }"
    @contextmenu.prevent
  >
    <div v-if="renaming" class="rename-row">
      <input
        ref="renameInput"
        v-model="renameValue"
        type="text"
        :aria-label="`重命名筛选 ${filter.name}`"
        @keyup.enter="commitRename"
        @keyup.esc="cancelRename"
        @blur="commitRename"
      />
      <button type="button" class="rename-confirm" @click="commitRename">确定</button>
    </div>
    <template v-else>
      <button
        v-for="item in items"
        :key="item.action"
        class="context-item"
        type="button"
        role="menuitem"
        @click="item.action === 'rename' ? startRename() : emit('action', item.action)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
        <span>{{ item.label }}</span>
      </button>
    </template>
  </div>
</template>
