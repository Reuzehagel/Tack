import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests don't start the Cloudflare and router plugins.
// `--mode workerd` runs the API tests on Miniflare instead of node:sqlite (worker/api-harness.ts): `pnpm test:workerd`.
export default defineConfig(({ mode }) => ({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts', 'server/**/*.test.ts'],
    setupFiles: ['scripts/quiet-oracles.ts'],
    env: { TACK_HARNESS: mode === 'workerd' ? 'workerd' : '' },
  },
}))
