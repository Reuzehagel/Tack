import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

// A value .dev.vars sets, for a text binding in development: cf dev doesn't override one from .dev.vars. fs through
// process.getBuiltinModule, since the Worker's types, which have no Node, check this file too.
type Fs = { existsSync(path: string): boolean; readFileSync(path: string, encoding: 'utf8'): string }
function devVar(name: string) {
  const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): Fs } }).process.getBuiltinModule('node:fs')
  return (fs.existsSync('.dev.vars') ? fs.readFileSync('.dev.vars', 'utf8') : '').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim() ?? ''
}

// What `pnpm run deploy` (scripts/cloudflare.ts) found on the account: the Worker's name, its database's ID and the
// custom domains it already serves. Deploy through it, not a bare `cf deploy`, which would drop the domains.
const deployEnv = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const workerName = deployEnv.TACK_WORKER || 'tack'
// The local copy's key under .cloudflare/state, which `pnpm db:migrate` and `pnpm db:seed` name too: any fixed value.
const LOCAL_DB = '16321210-59cf-438e-8e48-14ad343ca3ef'

export default defineConfig(({ mode }) => ({
  worker: {
    name: workerName,
    entrypoint,
    // The open tabs' push channel (worker/changes.ts): one object, named 'all', holding a hibernating WebSocket per tab.
    exports: { Changes: exports.durableObject({ storage: 'sqlite' }) },
    compatibilityDate: '2026-12-01',
    domains: (deployEnv.TACK_DOMAINS ?? '').split(',').filter(Boolean),
    // Workers Logs: console output and each request, queryable in the dashboard.
    observability: { enabled: true },
    // Daily at 03:00 UTC: deletes uploads no text has used for two days (worker/sweep-uploads.ts).
    triggers: [triggers.scheduled({ schedule: '0 3 * * *' })],
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({ id: mode === 'development' ? LOCAL_DB : deployEnv.TACK_D1_ID, name: workerName }),
      // Signs session cookies. Locally from .dev.vars; deployed, the first `pnpm run deploy` makes one.
      SESSION_SECRET: bindings.secret(),
      // Checks that a GitHub webhook delivery came from GitHub (POST /api/github/webhook). Set up in docs/data.md.
      GITHUB_WEBHOOK_SECRET: bindings.secret(),
      // GitHub's API, for the app's calls; empty is api.github.com. In development, .dev.vars may point it at
      // `pnpm fake-github serve`, which adds the line.
      GITHUB_API_URL: bindings.text(mode === 'development' ? devVar('GITHUB_API_URL') : ''),
      // `pnpm dev` signs you in as the seeded Ada, skipping the login page (devUser in worker/routes/dev.ts).
      // Empty in every build, and the Worker also only honours it on localhost. Set it to '' to test signing in.
      DEV_AUTO_SIGN_IN: bindings.text(mode === 'development' ? 'ada@tack.test' : ''),
      // Pasted images (worker/uploads.ts). `cf dev` keeps a local bucket under .cloudflare/state.
      UPLOADS: bindings.r2({ name: `${workerName}-uploads` }),
      // Invites by email (worker/email.ts), from EMAIL_FROM, whose domain must be onboarded to Email Service. `cf dev` only
      // logs what it would send. Deployed, an empty EMAIL_FROM means no email: Settings → Members makes a link to copy.
      EMAIL: bindings.sendEmail(),
      EMAIL_FROM: bindings.text(mode === 'development' ? 'tack@tack.test' : ''),
      // Five sign-in attempts a minute per IP, and five password changes a minute per user. The namespace is any number unique to this account.
      LOGIN_LIMIT: bindings.rateLimit({ namespace: '1001', simple: { limit: 5, period: 60 } }),
    },
  },
}))
