import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  // Tests with git start many processes, which is slow on Windows.
  test: { root: '.', pool: 'threads', maxConcurrency: 5, testTimeout: 40_000, include: ['kern/**/*.test.ts', 'server/**/*.test.ts', 'web/**/*.test.ts'] },
})
