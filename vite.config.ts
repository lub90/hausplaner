import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  // Tests with git start many processes. On a busy Windows computer one took up to 75 s, so the limit lies above the
  // 120 s after which the program itself stops a git command: a real hang still shows, with git's message.
  test: { root: '.', pool: 'threads', maxConcurrency: 5, testTimeout: 150_000, include: ['kern/**/*.test.ts', 'server/**/*.test.ts', 'web/**/*.test.ts'] },
})
