/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the game from /pitchside/ (set by .github/workflows/pages.yml); everywhere else /
  base: process.env.PAGES_BASE ?? '/',
  // engine tests (tests/): "fast" runs in well under a minute, "season" plays a whole season
  test: {
    projects: [
      { extends: true, test: { name: 'fast', include: ['tests/*.test.ts'], environment: 'node', testTimeout: 120_000, hookTimeout: 120_000 } },
      { extends: true, test: { name: 'season', include: ['tests/season/*.test.ts'], environment: 'node', testTimeout: 900_000, hookTimeout: 900_000 } },
    ],
  },
})
