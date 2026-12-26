# Hosting Tack: Cloudflare or your own machine

Tack runs one Worker (`worker/index.ts`) two ways.
Pick one per install; the code, the SQL and `migrations/` are the same.

- **Cloudflare**: `pnpm exec cf auth login`, then `pnpm run deploy`, which checks, migrates Cloudflare's D1 database and deploys the Worker with its bindings from `cloudflare.config.ts` (`scripts/cloudflare.ts`).
  It finds the Worker's D1 database and R2 bucket by name (`tack`, `tack-uploads`) and creates them when they're missing, as it makes `SESSION_SECRET` and `GITHUB_WEBHOOK_SECRET` when the Worker has none.
  A first deploy serves on the account's workers.dev address; a custom domain added to the Worker in the dashboard stays on every deploy after.
  `TACK_WORKER=<name>` deploys a second Tack beside it, with its own database and bucket.
  Invites go by email through Cloudflare Email Service once `EMAIL_FROM` in `cloudflare.config.ts` holds an address on a domain onboarded to Email Sending (Cloudflare dashboard → Email Service → Email Sending); empty, Settings → Members makes links to pass on.
  The first visit to the deployed address makes the first account (onboarding in `docs/app.md`); `pnpm add-user --remote` still adds or resets one from a terminal.
- **Self-hosted**: the same Worker on Node, with its data in a folder: `pnpm start` or a Docker image.
  The rest of this page.

## Self-hosted

Node 24 or later (`node:sqlite`; tested on 26) and pnpm, or Docker.

```sh
pnpm install
pnpm build    # cf build: the Worker bundle and the app, under .cloudflare/output
pnpm start    # applies migrations/, then serves http://127.0.0.1:3000
```

Then open it: the first visit makes your account, and Settings → Members invites the rest.
`pnpm add-user --self-hosted` adds one or sets a new password from a terminal.

Or in Docker, with the data in a volume:

```sh
docker build -t tack .
docker run -d --name tack -p 3000:3000 -v tack-data:/app/data --restart unless-stopped tack
```

`pnpm add-user --self-hosted`, `pnpm add-agent --self-hosted` and `pnpm db:sql "<SQL>" --self-hosted` work the same way (in Docker: `docker exec -it tack node scripts/add-user.ts --self-hosted`).
They open the SQLite file directly, so they work while the server runs.

Settings, as environment variables:

| Variable                | Default                           | What it does                                                                                                                                                                         |
| ----------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                  | `3000`                            | The port to listen on.                                                                                                                                                               |
| `HOST`                  | `127.0.0.1` (`0.0.0.0` in Docker) | The address to listen on.                                                                                                                                                            |
| `DATA_DIR`              | `data` (`/app/data` in Docker)    | Holds `tack.db` (SQLite), `uploads/` (pasted images) and `session-secret`. The scripts' `--self-hosted` reads the same variable.                                                     |
| `SESSION_SECRET`        | made once into `DATA_DIR`         | Signs session cookies. Changing it signs everyone out.                                                                                                                               |
| `GITHUB_WEBHOOK_SECRET` | none                              | A repository webhook made by hand. Settings → GitHub makes an app with its own secret instead (`docs/data/github.md`).                                                               |
| `SMTP_URL`              | none                              | The mail server invites go through, like `smtps://user:password@smtp.example.com` (465) or `smtp://…:587` (STARTTLS).                                                                |
| `EMAIL_FROM`            | none                              | The address invites and notification emails come from. With this and `SMTP_URL` set, Settings → Members emails invites and people get notification emails; without, it makes a link. |

### Serve it over https

The session cookie is `Secure`, so a browser keeps it only over https or on `localhost`/`127.0.0.1`: on `http://<homelab>:3000` signing in seems to work and then lands back on the login page.
Put Tack behind a reverse proxy that terminates TLS (Caddy, Tailscale Serve) and pass the original `Host` header through, with `X-Forwarded-Proto: https` (Caddy sends it), or the GitHub App's addresses start with http.
GitHub must reach that address for its webhook, so a GitHub link needs Tack on the internet, not only on a tailnet.

The proxy must pass WebSocket upgrades on `/api/changes` (Caddy and Tailscale Serve do), or tabs fall back to polling: changes by others then show within 15 seconds instead of at once.

Behind a proxy every request comes from the proxy's address, and the sign-in limit (five a minute) is kept per address, so all sign-ins share one limit.

`public/_headers` holds the security headers sent with the app's files, on Cloudflare and here: a Content-Security-Policy that runs no script but Tack's own, and no framing by other sites.
A proxy that adds its own script to pages needs that script allowed there.

Text answers go out compressed (brotli or gzip, whichever the client asks for), so the proxy needs no compression of its own, and one that has it leaves these as they are.

### Updating and backups

Pull, `pnpm build` (or rebuild the image) and restart: the server applies any new migration on start, recorded in the same `d1_migrations` table D1 uses.
Settings → Export and import (or `pnpm backup export --url <address>` with `TACK_TOKEN`) writes the whole Tack to one file, which imports into an empty Tack, here or on Cloudflare: the way to move between the two.
Or back up `DATA_DIR`: copy `tack.db` with `sqlite3 tack.db ".backup tack-backup.db"` (or stop the server first; it runs in WAL mode, so `tack.db-wal` holds recent writes) and the `uploads/` folder.

### How it works

`server/node.ts` imports the Worker as `cf build` bundles it (the same file Cloudflare runs; Node can't load `worker/*.ts` directly, whose imports have no extensions), builds the `Env` the Worker expects from `server/platform.ts`, and serves it with `node:http`:

| Cloudflare                            | Self-hosted                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| D1 (`DB`)                             | `d1()`: `node:sqlite` in D1's shape (prepare, bind, first, all, run, batch in a transaction)  |
| `cf d1 migrations apply`              | `migrate()` on start: each file once, in its own transaction                                  |
| R2 (`UPLOADS`)                        | `bucket()`: a file per upload in `DATA_DIR/uploads`, its content type in a `.json` beside it  |
| Rate Limiting (`LOGIN_LIMIT`)         | `limiter()`: a fixed window per key, in memory                                                |
| Cron Trigger (the daily upload sweep) | The Worker's `scheduled` on start and every 24 hours                                          |
| Workers Assets, single-page fallback  | Files from the build, `index.html` for any other path; `/api/*` goes to the Worker            |
| Compression at the edge               | `send()` in `server/compress.ts`: per answer, or once for the build's hashed files            |
| `cf-connecting-ip`                    | Set from the connecting socket, never taken from the client                                   |
| `ctx.waitUntil` (agent webhooks)      | The promise runs on after the answer; a failure is logged                                     |
| Send Email (`EMAIL`)                  | `smtp()`: nodemailer to `SMTP_URL`, only when it is set                                       |
| Durable Object `Changes` (push)       | `changes()`: `ctx.exports.Changes`, and a WebSocket server on the `upgrade` of `/api/changes` |

`server/platform.ts` has only what the Worker calls today.
When the Worker starts using another binding method (D1's `exec` or `raw`, R2's `list`), add it there too; every `worker/api-*.test.ts` runs the real Worker on these bindings.

Left out: S3-compatible storage for uploads (files on disk only), running more than one copy (the limiter is per process and SQLite is one file), and a slim image: it is about 1.5 GB, since it keeps the build's dependencies, which `scripts/` also need.
