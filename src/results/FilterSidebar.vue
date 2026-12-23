<script setup lang="ts">
import { computed } from 'vue'
import { parseFilters, type FilterKey } from '../search/filters'
import AdvancedFilters from './AdvancedFilters.vue'

const props = defineProps<{ query: string; collapsed: boolean }>()
const emit = defineEmits<{
  category: [value: string | null]
  edit: [key: FilterKey, value: string | null]
}>()

const categories: Array<{ label: string; value: string | null; icon: string }> = [
  { label: '全部', value: null, icon: 'grid' },
  { label: '文件', value: 'file:', icon: 'file' },
  { label: '文件夹', value: 'folder:', icon: 'folder' },
  { label: '文档', value: 'type:document', icon: 'file' },
  { label: '图片', value: 'type:image', icon: 'image' },
  { label: '视频', value: 'type:video', icon: 'video' },
  { label: '音频', value: 'type:audio', icon: 'music' },
  { label: '压缩包', value: 'type:archive', icon: 'archive' },
  { label: '代码', value: 'type:code', icon: 'code' },
  { label: '应用程序', value: 'type:app', icon: 'app' },
]

const filters = computed(() => parseFilters(props.query))
const selected = computed(() => {
  const type = filters.value.find((item) => item.key === 'type')?.value
  const folder = filters.value.find((item) => item.key === 'folder')
  if (folder) return '文件夹'
  if (filters.value.some((item) => item.key === 'file')) return '文件'
  const names: Record<string, string> = {
    document: '文档',
    image: '图片',
    video: '视频',
    audio: '音频',
    archive: '压缩包',
    code: '代码',
    app: '应用程序',
  }
  return type ? (names[type] ?? '全部') : '全部'
})
</script>

<template>
  <aside class="filter-sidebar" :class="{ collapsed }">
    <nav class="category-nav" aria-label="搜索分类">
      <button
        v-for="category in categories"
        :key="category.label"
        type="button"
        class="category"
        :class="{ active: selected === category.label }"
        :aria-pressed="selected === category.label"
        :title="collapsed ? category.label : undefined"
        @click="emit('category', category.value)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            v-if="category.icon === 'grid'"
            d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z"
          />
          <path v-else-if="category.icon === 'folder'" d="M3 6h7l2 2h9v11H3z" />
          <path
            v-else-if="category.icon === 'image'"
            d="M4 4h16v16H4zm0 11 5-5 4 4 3-3 4 4M8 8h.01"
          />
          <path v-else-if="category.icon === 'video'" d="M3 5h13v14H3zm13 4 5-3v10l-5-3z" />
          <path v-else-if="category.icon === 'music'" d="M9 18V5l11-2v13M9 8l11-2" />
          <path
            v-else-if="category.icon === 'archive'"
            d="M4 3h16v18H4zm6 4h4v3h-4zm2 3v2m-2 4h4"
          />
          <path v-else-if="category.icon === 'code'" d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
          <path v-else-if="category.icon === 'app'" d="M4 4h16v16H4zm5 5h6v6H9z" />
          <path v-else d="M6 3h8l4 4v14H6zm8 0v5h4" />
        </svg>
        <span>{{ category.label }}</span>
      </button>
    </nav>
    <div class="sidebar-filter-tools">
      <div v-if="filters.length" class="sidebar-filters" aria-label="当前筛选条件">
        <button
          v-for="filter in filters"
          :key="`${filter.start}-${filter.text}`"
          class="chip"
          type="button"
          :title="`移除 ${filter.text}`"
          @click="emit('edit', filter.key, null)"
        >
          {{ filter.text }} <span>×</span>
        </button>
      </div>
      <AdvancedFilters :query="query" @edit="(key, value) => emit('edit', key, value)" />
    </div>
  </aside>
</template>
