<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SearchKind } from '../../shared/contracts'
import { parseFilters, type FilterKey } from '../search/filters'
import FilterSelect from './FilterSelect.vue'
const sizeOptions = [
  { value: '', label: '不限' },
  { value: 'empty', label: '空文件' },
  { value: '>10mb', label: '大于 10 MB' },
  { value: '1mb..10mb', label: '1–10 MB' },
  { value: '<1mb', label: '小于 1 MB' },
]
const dateOptions = [
  { value: '', label: '不限' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '最近 7 天' },
  { value: '30d', label: '最近 30 天' },
]
const props = defineProps<{
  query: string
  kind: SearchKind | null
  folderName: string
  canSave: boolean
}>()
const defaultName = computed(
  () => props.query.trim() || props.folderName || (props.kind === 'folder' ? '文件夹' : '文件'),
)
const emit = defineEmits<{ edit: [key: FilterKey, value: string | null]; save: [name: string] }>()
const filters = computed(() => parseFilters(props.query))
const details = ref<HTMLDetailsElement | null>(null)
const saveName = ref('')
const current = (key: FilterKey) => filters.value.find((filter) => filter.key === key)?.value ?? ''
function value(event: Event) {
  return (event.target as HTMLInputElement | HTMLSelectElement).value.trim() || null
}
function apply(value: string | null, key: FilterKey) {
  emit('edit', key, value)
  details.value?.removeAttribute('open')
  utools.subInputFocus()
}
function saveCurrent() {
  if (!props.canSave) return
  emit('save', saveName.value.trim() || defaultName.value)
  saveName.value = ''
  details.value?.removeAttribute('open')
  utools.subInputFocus()
}
</script>

<template>
  <details ref="details" class="advanced-filters" @keydown.esc="details?.removeAttribute('open')">
    <summary>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" /></svg>
      <span class="summary-label">更多筛选</span>
      <span v-if="filters.length || kind" class="filter-count">{{
        filters.length + (kind ? 1 : 0)
      }}</span>
    </summary>
    <div class="filter-popover">
      <div v-if="filters.length || kind" class="popover-section">
        <span class="popover-title">当前条件</span>
        <div class="popover-chips">
          <button v-if="kind" class="chip" type="button" @click="emit('edit', kind, null)">
            {{ kind === 'file' ? '文件' : '文件夹' }}
          </button>
          <button
            v-for="filter in filters"
            :key="`${filter.start}-${filter.text}`"
            class="chip"
            type="button"
            :title="`移除 ${filter.text}`"
            @click="emit('edit', filter.key, null)"
          >
            {{ filter.text }}
          </button>
        </div>
      </div>
      <label
        >扩展名<input
          :value="current('ext')"
          placeholder="例如 pdf;docx"
          @change="apply(value($event), 'ext')"
      /></label>
      <label
        >文件大小
        <FilterSelect
          :model-value="current('size')"
          :options="sizeOptions"
          drop-up
          @change="apply($event || null, 'size')"
        />
      </label>
      <label
        >修改时间
        <FilterSelect
          :model-value="current('dm')"
          :options="dateOptions"
          drop-up
          @change="apply($event || null, 'dm')"
        />
        <input
          type="month"
          :value="/^\d{4}-\d{2}$/.test(current('dm')) ? current('dm') : ''"
          @change="apply(value($event), 'dm')"
        />
      </label>
      <div v-if="canSave" class="popover-section">
        <span class="popover-title">保存当前查询</span>
        <div class="save-row">
          <input v-model="saveName" :placeholder="defaultName" @keyup.enter="saveCurrent" />
          <button type="button" class="save-button" @click="saveCurrent">保存</button>
        </div>
      </div>
    </div>
  </details>
</template>
