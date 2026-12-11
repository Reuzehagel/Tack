import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'tack',
    entrypoint,
    compatibilityDate: '2026-12-01',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      // Dev uses a local copy under .cloudflare/state, which `pnpm db:migrate` and `pnpm db:seed` write to.
      DB: bindings.d1({ id: '16321210-59cf-438e-8e48-14ad343ca3ef', name: 'tack' }),
      // Signs session cookies. Locally from .dev.vars; deployed: `npx wrangler secret put SESSION_SECRET --name tack`.
      SESSION_SECRET: bindings.secret(),
      // Five sign-in attempts a minute per IP. The namespace is any number unique to this account.
      LOGIN_LIMIT: bindings.rateLimit({ namespace: '1001', simple: { limit: 5, period: 60 } }),
    },
  },
})
