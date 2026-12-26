<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { lockSidebarResize } from './menuOpen'

const props = defineProps<{
  label?: string
  customized?: boolean
  hiddenLabels?: string[]
  x: number
  y: number
}>()
const emit = defineEmits<{
  rename: [name: string]
  restoreName: []
  hide: []
  show: [label: string]
  close: []
}>()

const menu = ref<HTMLElement | null>(null)
const left = ref(props.x)
const top = ref(props.y)
const renaming = ref(false)
const renameValue = ref('')
const renameInput = ref<HTMLInputElement | null>(null)

const manageMode = computed(() => props.hiddenLabels !== undefined && props.hiddenLabels.length > 0)
const items = computed(() => {
  if (manageMode.value) return []
  return props.customized
    ? [
        { action: 'rename' as const, label: '重命名', icon: 'M4 20h4l10-10-4-4L4 16v4zM13 7l4 4' },
        { action: 'restore' as const, label: '恢复默认名称', icon: 'M4 6h16M4 12h10m-3-3 3 3-3 3' },
        { action: 'hide' as const, label: '隐藏此分类', icon: 'M5 7h14M9 7V5h6v2m-7 0v12m4-12v12' },
      ]
    : [
        { action: 'rename' as const, label: '重命名', icon: 'M4 20h4l10-10-4-4L4 16v4zM13 7l4 4' },
        { action: 'hide' as const, label: '隐藏此分类', icon: 'M5 7h14M9 7V5h6v2m-7 0v12m4-12v12' },
      ]
})

function startRename() {
  renameValue.value = props.label ?? ''
  renaming.value = true
  void nextTick(() => renameInput.value?.focus())
}

function runAction(action: 'rename' | 'restore' | 'hide') {
  if (action === 'rename') startRename()
  else if (action === 'restore') emit('restoreName')
  else emit('hide')
  if (action !== 'rename') emit('close')
}

function showCategory(label: string) {
  emit('show', label)
  emit('close')
}

function commitRename() {
  const name = renameValue.value.trim()
  renaming.value = false
  if (name && props.label && name !== props.label) emit('rename', name)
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
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (renaming.value) cancelRename()
    else emit('close')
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
    aria-label="分类编辑"
    :style="{ left: `${left}px`, top: `${top}px` }"
    @contextmenu.prevent
  >
    <template v-if="manageMode">
      <button
        v-for="item in hiddenLabels!"
        :key="item"
        class="context-item"
        type="button"
        role="menuitem"
        @click="showCategory(item)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M4 12h10m-3-3 3 3-3 3" />
        </svg>
        <span>恢复显示「{{ item }}」</span>
      </button>
    </template>
    <template v-else>
      <div v-if="renaming" class="rename-row">
        <input
          ref="renameInput"
          v-model="renameValue"
          type="text"
          :aria-label="`重命名分类 ${label}`"
          @keyup.enter="commitRename"
          @keyup.esc="cancelRename"
          @blur="commitRename"
        />
        <button type="button" class="rename-confirm" @click="commitRename">确定</button>
      </div>
      <template v-else>
        <div class="context-separator"></div>
        <button
          v-for="item in items"
          :key="item.action"
          class="context-item"
          type="button"
          role="menuitem"
          @click="runAction(item.action)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>
          <span>{{ item.label }}</span>
        </button>
      </template>
    </template>
  </div>
</template>
