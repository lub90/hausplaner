import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: '.', include: ['kern/**/*.test.ts', 'server/**/*.test.ts', 'web/**/*.test.ts'] },
})
