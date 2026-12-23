import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests don't start the Cloudflare and router plugins.
// `--mode workerd` runs the API tests on Miniflare instead of node:sqlite (worker/api-harness.ts): `pnpm test:workerd`.
export default defineConfig(({ mode }) => ({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['scripts/no-git-env.ts', 'scripts/quiet-oracles.ts'],
    env: { TACK_HARNESS: mode === 'workerd' ? 'workerd' : '' },
    // Every D1 query on Miniflare is a round trip to workerd, so with several checks running at once the MCP tests
    // (hundreds of queries each) and the harness's boot pass the 5 s and 10 s defaults; still finite, so a hang fails.
    // On node, checks running at once starve the MCP tool-list tests (28 tool calls in one test) and the harness's boot
    // past those defaults too.
    testTimeout: mode === 'workerd' ? 30_000 : 15_000,
    hookTimeout: 60_000,
  },
}))
