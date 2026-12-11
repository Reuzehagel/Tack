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
    },
  },
})
