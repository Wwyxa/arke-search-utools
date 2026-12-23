import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  base: './',
  build: {
    target: 'chrome132',
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
