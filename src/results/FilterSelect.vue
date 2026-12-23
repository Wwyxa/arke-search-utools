<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{
  modelValue: string
  options: Array<{ value: string; label: string }>
  dropUp?: boolean
}>()
const emit = defineEmits<{ change: [value: string]; open: [] }>()
const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const list = ref<HTMLElement | null>(null)
const activeIndex = ref(0)
const choices = computed(() => {
  const options = [...props.options]
  if (props.modelValue && !options.some((option) => option.value === props.modelValue)) {
    options.push({ value: props.modelValue, label: props.modelValue })
  }
  return options
})
const label = computed(
  () => choices.value.find((option) => option.value === props.modelValue)?.label ?? '不限',
)

function onPointerdown(event: PointerEvent) {
  if (!trigger.value?.parentElement?.contains(event.target as Node)) open.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (!open.value) return
  if (['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
    event.stopPropagation()
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    open.value = false
    trigger.value?.focus()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const delta = event.key === 'ArrowDown' ? 1 : -1
    activeIndex.value = (activeIndex.value + delta + choices.value.length) % choices.value.length
    list.value?.children[activeIndex.value]?.scrollIntoView({ block: 'nearest' })
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    activeIndex.value = event.key === 'Home' ? 0 : choices.value.length - 1
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    choose(choices.value[activeIndex.value]?.value ?? '')
  }
}
async function toggle() {
  if (open.value) {
    open.value = false
    return
  }
  emit('open')
  activeIndex.value = Math.max(
    0,
    choices.value.findIndex((option) => option.value === props.modelValue),
  )
  open.value = true
  await nextTick()
  list.value?.focus()
  list.value?.children[activeIndex.value]?.scrollIntoView({ block: 'nearest' })
}
function choose(value: string) {
  emit('change', value)
  open.value = false
  trigger.value?.focus()
}
onMounted(() => document.addEventListener('pointerdown', onPointerdown, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerdown, true))
</script>

<template>
  <span class="filter-select">
    <button
      ref="trigger"
      class="select-trigger"
      type="button"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="toggle"
      @keydown.down.prevent.stop="!open && toggle()"
      @keydown.up.prevent.stop="!open && toggle()"
    >
      <span>{{ label }}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
    </button>
    <div
      v-if="open"
      ref="list"
      class="select-options"
      :class="{ 'drop-up': dropUp }"
      role="listbox"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <button
        v-for="(option, index) in choices"
        :key="option.value"
        class="select-option"
        :class="{ active: index === activeIndex, selected: option.value === modelValue }"
        type="button"
        role="option"
        :aria-selected="option.value === modelValue"
        @click="choose(option.value)"
        @pointermove="activeIndex = index"
      >
        {{ option.label }}
        <span v-if="option.value === modelValue">✓</span>
      </button>
    </div>
  </span>
</template>
