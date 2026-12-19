import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests don't start the Cloudflare and router plugins.
// `--mode workerd` runs the API tests on Miniflare instead of node:sqlite (worker/api-harness.ts): `pnpm test:workerd`.
export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The Worker's code runs in Node here; the OAuth library imports this only to tell a class handler from an object.
      'cloudflare:workers': fileURLToPath(new URL('./server/cloudflare-workers.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['scripts/quiet-oracles.ts'],
    // Inlined so the alias above reaches its import.
    server: { deps: { inline: ['@cloudflare/workers-oauth-provider'] } },
    env: { TACK_HARNESS: mode === 'workerd' ? 'workerd' : '' },
    // Every D1 query on Miniflare is a round trip to workerd, so with several checks running at once the MCP tests
    // (hundreds of queries each) and the harness's boot pass the 5 s and 10 s defaults; still finite, so a hang fails.
    // On node, three checks at once starve the MCP tool-list tests (25 tool calls in one test) past 5 s too.
    ...(mode === 'workerd' ? { testTimeout: 30_000, hookTimeout: 60_000 } : { testTimeout: 15_000 }),
  },
}))
