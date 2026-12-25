import { onBeforeUnmount } from 'vue'

// 菜单打开期间禁用侧栏分隔线交互，避免鼠标在菜单上移动时触发分隔线反馈
export function lockSidebarResize() {
  const root = document.documentElement
  root.classList.add('menu-open')
  onBeforeUnmount(() => root.classList.remove('menu-open'))
}
