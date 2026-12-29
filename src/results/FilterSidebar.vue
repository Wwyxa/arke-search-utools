<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PreferenceStore } from '../settings/usePreferences'
import type { SearchKind } from '../../shared/contracts'
import {
  canonicalType,
  isCategory,
  parseFilters,
  type FilterKey,
  type SavedFilter,
} from '../search/filters'
import { useCategoryCustomization } from '../search/useCategoryCustomization'
import AdvancedFilters from './AdvancedFilters.vue'
import CategoryMenu from './CategoryMenu.vue'
import SavedFilterMenu, { type SavedFilterAction } from './SavedFilterMenu.vue'

const props = defineProps<{
  query: string
  collapsed: boolean
  kind: SearchKind | null
  preferences: PreferenceStore
  confirmed: boolean
  folderName: string
  savedFilters: SavedFilter[]
  activeSavedId: string | null
}>()
const emit = defineEmits<{
  category: [value: string | null]
  edit: [key: FilterKey, value: string | null]
  save: [name: string]
  exitFolder: []
  apply: [filter: SavedFilter]
  rename: [filter: SavedFilter, name: string]
  update: [filter: SavedFilter]
  remove: [filter: SavedFilter]
}>()

const menuFilter = ref<SavedFilter | null>(null)
const savedMenuX = ref(0)
const savedMenuY = ref(0)
const categoryCustomization = useCategoryCustomization(props.preferences)
const { displayName } = categoryCustomization
const menuCategory = ref<string | null>(null)
const categoryMenuX = ref(0)
const categoryMenuY = ref(0)
const managing = ref(false)

function openCategoryMenu(event: MouseEvent, label: string) {
  menuCategory.value = label
  categoryMenuX.value = event.clientX
  categoryMenuY.value = event.clientY
  managing.value = false
}

function openCategoryManagement(event: MouseEvent) {
  menuCategory.value = null
  managing.value = true
  categoryMenuX.value = event.clientX
  categoryMenuY.value = event.clientY
}

function openSavedMenu(event: MouseEvent, filter: SavedFilter) {
  menuFilter.value = filter
  savedMenuX.value = event.clientX
  savedMenuY.value = event.clientY
}

function onSavedMenuAction(action: SavedFilterAction) {
  const filter = menuFilter.value
  menuFilter.value = null
  if (!filter) return
  if (action === 'update') emit('update', filter)
  else if (action === 'remove') emit('remove', filter)
}

const savedItems = computed(() =>
  props.savedFilters.map((filter) => ({ filter, active: filter.id === props.activeSavedId })),
)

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
const visibleCategories = computed(() =>
  categories.filter((category) => !categoryCustomization.hidden.value.includes(category.label)),
)
const selected = computed(() => {
  const active = filters.value.filter(isCategory)
  const kind = active.filter((item) => item.key !== 'type').at(-1)?.key ?? props.kind
  if (kind === 'folder') return '文件夹'
  if (kind === 'file') return '文件'
  const types = new Set(
    active.flatMap(({ value }) => value.split(/[;,]/).filter(Boolean).map(canonicalType)),
  )
  if (types.size !== 1) return '全部'
  const [type] = types
  if (type === 'folder') return '文件夹'
  return categories.find((category) => category.value === `type:${type}`)?.label ?? '全部'
})
</script>

<template>
  <aside class="filter-sidebar" :class="{ collapsed }">
    <nav class="category-nav" aria-label="搜索分类">
      <button
        v-for="category in visibleCategories"
        :key="category.label"
        type="button"
        class="category"
        :class="{ active: selected === category.label }"
        :aria-pressed="selected === category.label"
        :title="collapsed ? displayName(category.label) : undefined"
        @click="emit('category', category.value)"
        @contextmenu.prevent="openCategoryMenu($event, category.label)"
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
        <span>{{ displayName(category.label) }}</span>
      </button>
      <button
        v-for="item in savedItems"
        :key="item.filter.id"
        type="button"
        class="category saved-category"
        :class="{ active: item.active }"
        :aria-pressed="item.active"
        :title="item.filter.name"
        @click="emit('apply', item.filter)"
        @contextmenu.prevent="openSavedMenu($event, item.filter)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 3h12v18l-6-4-6 4zM9 9h6m-6 4h6" />
        </svg>
        <span>{{ item.filter.name }}</span>
      </button>
      <button
        v-if="categoryCustomization.hidden.value.length"
        class="category category-manage"
        type="button"
        title="管理隐藏的分类"
        @click="openCategoryManagement"
        @contextmenu.prevent="openCategoryManagement"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M7 12h10m-7 6h4" />
        </svg>
        <span>管理</span>
      </button>
    </nav>
    <div class="sidebar-filter-tools">
      <div
        v-if="(!collapsed && (filters.length || kind)) || folderName"
        class="sidebar-filters"
        aria-label="当前筛选条件与范围"
      >
        <button
          v-if="folderName"
          class="chip folder-chip"
          type="button"
          aria-label="退出文件夹搜索"
          :title="`退出「${folderName}」内搜索`"
          @click="emit('exitFolder')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h7l2 2h9v11H3z" />
          </svg>
        </button>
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
      <AdvancedFilters
        :query="query"
        :kind="kind"
        :folder-name="folderName"
        :can-save="confirmed && Boolean(filters.length || folderName || kind)"
        @edit="(key, value) => emit('edit', key, value)"
        @save="(name) => emit('save', name)"
      />
    </div>
    <SavedFilterMenu
      v-if="menuFilter"
      :filter="menuFilter"
      :x="savedMenuX"
      :y="savedMenuY"
      @action="onSavedMenuAction"
      @rename="(filter, name) => emit('rename', filter, name)"
      @close="menuFilter = null"
    />
    <CategoryMenu
      v-if="menuCategory"
      :label="displayName(menuCategory)"
      :customized="Boolean(categoryCustomization.renames.value[menuCategory])"
      :x="categoryMenuX"
      :y="categoryMenuY"
      @rename="(name) => categoryCustomization.rename(menuCategory ?? '', name)"
      @restore-name="() => categoryCustomization.restoreName(menuCategory ?? '')"
      @hide="() => categoryCustomization.hide(menuCategory ?? '')"
      @close="menuCategory = null"
    />
    <CategoryMenu
      v-else-if="managing"
      :hidden-labels="categoryCustomization.hidden.value"
      :x="categoryMenuX"
      :y="categoryMenuY"
      @show="(label) => categoryCustomization.show(label)"
      @close="managing = false"
    />
  </aside>
</template>
