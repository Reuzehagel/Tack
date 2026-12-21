# Load test

A k6 load test and a contract lock for the API's hot reads, run against a local production build, never production (TCK-175).
Parked: at production's size (175 issues, 3 users in December 2026) the API isn't slow, and a laptop can't measure what would be (D1 round trips).

## Running it

1. `pnpm perf data`: rebuilds this checkout's local database as the migrations plus `perf/data.sql` (2,000 issues, 25,000 events, 21,451 notifications, all values fixed).
   Stop the dev server first.
2. `pnpm build`, then `pnpm preview --host 127.0.0.1 --port 5174 --strictPort`: the production build, with no dev auto sign-in.
   `.dev.vars` needs `SESSION_SECRET` (`pnpm dev-login`).
3. `pnpm perf contract`: checks 4,874 answers (status, content type, cache control, whether a cookie is set, and a hash of the body with object keys sorted) against `perf/contract.json`.
   Never record it again: if a change fails it, the change is wrong.
4. `pnpm perf load <label> [--mode each|together] [--seconds n]`: k6 (`winget install GrafanaLabs.k6`) at a fixed arrival rate.
   `each` runs one endpoint at a time and `together` runs the app's own mix.
   Results go in `perf/results/`.

The load test never writes, so `/api/inbox` runs without `?today=`, which records due events.

## What one baseline run found (December 2026, one laptop)

The numbers below are relative costs, not latency to expect in production.
The local proxy alone adds 11 ms, the local Worker handles one request at a time on the same CPU as k6, and the local D1 has no network between it and the Worker.

- `GET /api/issues` is the cost: 2.2 MB at this size, 54 ms p50 inside the Worker.
  D1 takes 33 ms of that (7 ms of it is the SQL itself, the rest is moving 2,000 rows by 18 columns), and JS takes 20 ms (`toIssue`, `relationsOf` scanning every relation for every issue, then serializing).
  Every open tab asks for it every 15 seconds, and locally every other request waits behind it.
- Every authenticated request makes two D1 calls in a row: the session's user, then the query.
- `GET /api/documents` and `GET /api/pull-requests` send every document's content and 300 pull requests, so their cost is size.
- Production's D1 runs in WEUR with read replication off.

## If Tack grows

- Build `/api/issues`' JSON in SQL, one string per issue, and add `sortOrder` in JS (SQLite's JSON can print a REAL with fewer digits than JavaScript), with relations grouped once instead of per issue.
- Ask before structural changes: Smart Placement and D1 read replicas only help users far from WEUR, and an edge cache of `/api/issues` would serve stale issues.
- API changes that would change responses, so are out of scope here: a list without descriptions or document content, a page size, and asking for issues changed since a time instead of all of them.
