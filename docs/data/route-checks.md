# Route tests and body checks

## Tests

The `worker/api-*.test.ts` files call every route against a real local D1, one file per area (signing in and the account, issues, projects and labels, comments and the Inbox, documents, uploads, GitHub).
`worker/api-harness.ts` gives each file its own bindings with every migration applied, so the files run in parallel; the Worker's `fetch` runs in Node with them.
`pnpm check` runs them twice at once: on the self-hosted server's bindings (`server/platform.ts`: node:sqlite, a folder for uploads, an in-memory limit), and with `pnpm test:workerd` on Miniflare, the engine `cf dev` runs, as on Cloudflare.
A test that passes on one and fails on the other is a difference between D1 and the self-hosted bindings to fix in `server/platform.ts`.
After every write and every test, the harness checks that a tab that kept its parts of the issue list shows what a full load says (`inStep`).
A new route gets a test in its area's file.
A check that another request can undo before the write goes in the batch too, with `refuseWhen` (`worker/refuse.ts`), which fails the batch, and `retryRefused` runs the route's check again to say why.
To show a route closes a race, `pauseAt(/SQL/)` holds the next statement matching it until `release()`, so another request runs in between (on both engines; the MCP edit test in `worker/api-mcp-issues.test.ts` does it).
An error a route doesn't handle is logged and answered as a JSON 500, like every other failure.

## Body checks

`worker/issue-input.ts` validates every issue, label, project, comment, reaction, question and answer body (`worker/text.ts`: limits count code points, as SQLite does, so 😀 is one, and a title needs something visible, and its route refuses one that starts with a NUL character, where SQLite's `length()` stops; a reaction is one emoji on Unicode's recommended list).
`worker/document-input.ts` does the same for documents and `worker/relations.ts` for relations.
Each has an oracle (`worker/*.oracle.test.ts`) that holds it to that.
Limits the app, a script or an edit's SQL hold too are in `worker/limits.ts`, which imports nothing, so all of them can import it.
`worker/account-input.ts` validates the account routes, with its own oracle: name and picture limits count characters the same way, a picture is any text the URL parser reads as https, and passwords count as `pnpm add-user` counts them (JavaScript's length) and are never trimmed.
