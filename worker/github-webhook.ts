// POST /api/github/webhook: what GitHub tells Tack. Each event's body is read by its parser in github.ts (the trust
// boundary, held by its oracles); this file stores what they return and moves issues with their pull requests.
import {
  type PullRequestEvent,
  parseCheckRunEvent,
  parseInstallationEvent,
  parsePullRequestEvent,
  parsePushEvent,
  parseReviewEvent,
  parseStatusEvent,
  verifySignature,
} from './github'
import { getApp, storeInstallation } from './github-app'
import { error } from './routes/table'
import { refuseWhen, retryRefused } from './refuse'
import { checksOf, isOpenIssue, now } from './sql'

const done = () => new Response(null, { status: 204 })

// Every project key, current or former: a PR named before a project's key changed still finds its issues.
export const projectKeys = async (db: D1Database) =>
  (await db.prepare('SELECT key FROM projects UNION SELECT key FROM project_former_keys').all<{ key: string }>()).results.map((one) => one.key)

// Deliveries come late, out of order and more than once, a redelivery of an old one days after. What a payload says about
// when settles which is newer, read here because the parsers in github.ts leave it out: a time as GitHub writes it, or an
// id, which only grows, or null. The delivery's own id wouldn't do: a late one has its own, and so does the same event
// sent to both the app and a repository's webhook.
const at = (body: unknown, ...path: string[]) =>
  path.reduce<unknown>((value, key) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined), body)
export const timeAt = (body: unknown, ...path: string[]) => {
  const time = at(body, ...path)
  return typeof time === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(time) ? time : null
}
const idAt = (body: unknown, ...path: string[]) => {
  const id = at(body, ...path)
  return Number.isSafeInteger(id) && (id as number) > 0 ? (id as number) : null
}

const repoTables = ['issue_pull_requests', 'pull_request_reviews', 'pull_requests', 'issue_commits', 'commits', 'check_runs', 'commit_statuses']

// The name a delivery's repository goes by now. Everything GitHub sent is kept by the repository's name, so when the
// repository was renamed, what's kept under an old name moves to the new one (a pull request there twice keeps the new
// name's row). seenAt is when GitHub last changed the repository as this delivery saw it, null for now: a rename changes
// it, so a late delivery with the old name doesn't rename it back.
// shortcut: a new repository that takes the old name of one Tack has heard nothing from since shares its rows.
export async function settleRepo(db: D1Database, repo: string, repoId: number, seenAt: string | null) {
  const [known, stored] = await db.batch<{ name: string; seenAt: string | null }>([
    db.prepare('SELECT name, seen_at AS seenAt FROM github_repo_names WHERE repo_id = ?').bind(repoId),
    db.prepare('SELECT DISTINCT repo AS name FROM pull_requests WHERE repo_id = ?').bind(repoId),
  ])
  const last = known!.results[0]
  const late = last?.seenAt && seenAt && seenAt < last.seenAt
  const name = late ? last.name : repo
  const old = [...new Set([...known!.results, ...stored!.results].map((row) => row.name))].filter((other) => other !== name)
  if (!old.length && last && (late || (seenAt ?? last.seenAt) === last.seenAt)) return name
  await db.batch([
    ...old.flatMap((from) => [
      db
        .prepare('DELETE FROM issue_pull_requests WHERE repo = ?1 AND pr_number IN (SELECT number FROM pull_requests WHERE repo = ?2)')
        .bind(from, name),
      ...repoTables.flatMap((table) => [
        db.prepare(`UPDATE OR IGNORE ${table} SET repo = ? WHERE repo = ?`).bind(name, from),
        db.prepare(`DELETE FROM ${table} WHERE repo = ?`).bind(from),
      ]),
      ...['pull_requests', 'commits'].map((table) =>
        db.prepare(`UPDATE ${table} SET url = replace(url, '/' || ?1 || '/', '/' || ?2 || '/') WHERE repo = ?2`).bind(from, name),
      ),
      db
        .prepare(
          `UPDATE issue_events SET to_value = json_set(to_value, '$.repo', ?2, '$.url', replace(json_extract(to_value, '$.url'), '/' || ?1 || '/', '/' || ?2 || '/'))
           WHERE kind LIKE 'pr-%' AND json_extract(to_value, '$.repo') = ?1`,
        )
        .bind(from, name),
    ]),
    db.prepare('UPDATE github_repos SET full_name = ? WHERE id = ? AND full_name <> ?1').bind(name, repoId),
    db
      .prepare(
        `INSERT INTO github_repo_names (repo_id, name, seen_at) VALUES (?, ?, ?)
         ON CONFLICT (repo_id) DO UPDATE SET name = excluded.name, seen_at = coalesce(excluded.seen_at, seen_at)`,
      )
      .bind(repoId, name, late ? last.seenAt : seenAt),
  ])
  return name
}

// The issues a JSON list of keys (?1, or the parameter given) names, by their key or one they had before a move. Each key
// is split into its project and number, which issues_by_key finds; the WHERE keeps only one written exactly as the
// issue's is, since the CAST reads 007 as 7. CROSS JOIN is SQLite's way to keep the join in the order written.
const mentioned = (list = '?1') => `SELECT issues.number FROM json_each(${list}) AS named
  CROSS JOIN projects ON projects.key = substr(named.value, 1, instr(named.value, '-') - 1)
  CROSS JOIN issues ON issues.project_id = projects.id AND issues.key_number = CAST(substr(named.value, instr(named.value, '-') + 1) AS INTEGER)
  WHERE projects.key || '-' || issues.key_number = named.value
  UNION SELECT issue_number FROM issue_former_keys WHERE key IN (SELECT value FROM json_each(${list}))`

// Records pr-checks on the issues each open pull request at this head commit mentions, when its combined checks are
// failing or passing and the last pr-checks for that PR and commit on the issue said otherwise: once per change, so a
// redelivery, another check finishing or a rerun that ends the same way records nothing. The notify_event trigger tells
// the assignee, which also wakes an agent's MCP wait. CROSS JOIN keeps SQLite from starting at the links, every one of the
// repository's for each check that reports.
const recordChecks = (db: D1Database, repo: string, sha: string) =>
  db
    .prepare(
      `INSERT INTO issue_events (issue_number, kind, to_value)
       SELECT link.issue_number, 'pr-checks', json_object('repo', pr.repo, 'number', pr.number, 'title', pr.title, 'url', pr.url, 'checks', pr.checks, 'sha', pr.head_sha)
       FROM (SELECT repo, number, title, url, head_sha, ${checksOf('pull_requests')} AS checks FROM pull_requests WHERE repo = ?1 AND head_sha = ?2 AND state = 'open') pr
       CROSS JOIN issue_pull_requests link ON link.repo = pr.repo AND link.pr_number = pr.number
       WHERE pr.checks IN ('failing', 'passing') AND pr.checks IS NOT (
         SELECT json_extract(to_value, '$.checks') FROM issue_events WHERE issue_number = link.issue_number AND kind = 'pr-checks'
           AND json_extract(to_value, '$.repo') = pr.repo AND json_extract(to_value, '$.number') = pr.number AND json_extract(to_value, '$.sha') = pr.head_sha
         ORDER BY id DESC LIMIT 1)`,
    )
    .bind(repo, sha)

// The actions that move a pull request between draft, review and closed, after which its issues follow it.
const stages: string[] = ['opened', 'reopened', 'ready_for_review', 'converted_to_draft', 'review_requested']

// Stores a pull request as GitHub describes it and links it to the issues it mentions now, replacing its old links;
// each link says whether the PR moves the issue (its key is in the title or branch, or after a closing word) or only
// mentions it. With `record`, a newly linked issue gets a pr-linked event and a close without a merge is recorded, and,
// with `autoStatus`, a merge moves its moving issues to Done and an open PR moves them forward: a draft to In Progress,
// one ready for review to In Review, never backwards. A backfill stores without recording. Each event comes before its
// UPDATE, so it reads the status the issue leaves; the notify_event trigger tells the assignee.
// changedAt is when GitHub last changed the pull request as this delivery saw it. One from before the newest stored
// changes nothing, and neither does anything after a merge that says it isn't merged; one that repeats what's stored
// moves nothing again.
type Storing = { record: boolean; autoStatus: boolean; changedAt: string | null }
export const storePullRequest = (db: D1Database, pr: PullRequestEvent, options: Storing) => retryRefused(() => store(db, pr, options))

async function store(db: D1Database, pr: PullRequestEvent, { record, autoStatus, changedAt }: Storing) {
  const { action, repo, repoId, number, title, url, state, draft, headSha, author, authorId } = pr
  const row = '(SELECT json_array(state, draft, changed_at) FROM pull_requests WHERE repo = ? AND number = ?)'
  const { before } = (await db.prepare(`SELECT ${row} AS before`).bind(repo, number).first<{ before: string | null }>())!
  const [oldState, oldDraft, oldChange] = before ? (JSON.parse(before) as [string, number, string | null]) : []
  if ((oldState === 'merged' && state !== 'merged') || (oldChange && changedAt && changedAt < oldChange)) return { linked: 0, done: 0 }
  const differs = oldState !== state || oldDraft !== Number(draft)
  const isNew = differs || !oldChange || !changedAt || changedAt > oldChange
  // A change of stage whose own delivery is late or lost still shows in the next one.
  const changesStage = (stages.includes(action) && isNew) || (before !== null && differs)
  const closes = state === 'closed' && (action === 'closed' ? isNew : before !== null && differs)
  const merges = state === 'merged' && oldState !== 'merged' && (action === 'closed' || before !== null)
  const [keys, moves] = [JSON.stringify(pr.keys), JSON.stringify(pr.moves)]
  const json = JSON.stringify({ repo, number, title, url })
  const linked = 'SELECT issue_number FROM issue_pull_requests WHERE repo = ?2 AND pr_number = ?3'
  const target = state !== 'open' ? null : draft ? 'in-progress' : 'in-review'
  const from = target === 'in-progress' ? "('backlog', 'todo')" : "('backlog', 'todo', 'in-progress')"
  // An issue moves when the PR changed stage, or when this delivery is the first to move it.
  const moving = `number IN (${mentioned()}) AND status IN ${from} AND (?5 OR number NOT IN (${linked} AND moves = 1))`
  const statements = [
    refuseWhen(db, `${row} IS NOT ?`, repo, number, before),
    db
      .prepare(
        `INSERT INTO pull_requests (repo, number, title, url, state, author, repo_id, draft, head_sha, author_id, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (repo, number) DO UPDATE SET title = excluded.title, url = excluded.url, state = excluded.state, author = excluded.author,
           repo_id = excluded.repo_id, draft = excluded.draft, head_sha = excluded.head_sha, author_id = excluded.author_id,
           changed_at = coalesce(excluded.changed_at, changed_at), updated_at = ${now}`,
      )
      .bind(repo, number, title, url, state, author, repoId, Number(draft), headSha, authorId, changedAt),
  ]
  if (record) {
    statements.push(
      db
        .prepare(
          `INSERT INTO issue_events (issue_number, kind, to_value)
           SELECT number, 'pr-linked', json_set(?4, '$.fixes', json(iif(number IN (${mentioned('?5')}), 'true', 'false')))
           FROM (${mentioned()}) WHERE number NOT IN (${linked})`,
        )
        .bind(keys, repo, number, json, moves),
    )
    if (target && autoStatus) {
      const moved = JSON.stringify({ repo, number, title, url, status: target })
      statements.push(
        db
          .prepare(
            `INSERT INTO issue_events (issue_number, kind, from_value, to_value) SELECT number, 'pr-moved', status, ?4 FROM issues WHERE ${moving}`,
          )
          .bind(moves, repo, number, moved, Number(changesStage)),
        db.prepare(`UPDATE issues SET status = ?4, updated_at = ${now} WHERE ${moving}`).bind(moves, repo, number, target, Number(changesStage)),
      )
    }
    if (closes) {
      statements.push(
        db.prepare(`INSERT INTO issue_events (issue_number, kind, to_value) SELECT number, 'pr-closed', ?2 FROM (${mentioned()})`).bind(keys, json),
      )
    }
    if (merges && autoStatus) {
      statements.push(
        db
          .prepare(
            `INSERT INTO issue_events (issue_number, kind, from_value, to_value) SELECT number, 'pr-merged', status, ?2 FROM issues WHERE number IN (${mentioned()}) AND ${isOpenIssue}`,
          )
          .bind(moves, json),
        db
          .prepare(`UPDATE issues SET status = 'done', updated_at = ${now} WHERE number IN (${mentioned()}) AND ${isOpenIssue} RETURNING number`)
          .bind(moves),
      )
    }
  }
  statements.push(
    db.prepare('DELETE FROM issue_pull_requests WHERE repo = ? AND pr_number = ?').bind(repo, number),
    db
      .prepare(
        `INSERT INTO issue_pull_requests (issue_number, repo, pr_number, moves) SELECT number, ?2, ?3, number IN (${mentioned('?4')}) FROM (${mentioned()})
         RETURNING issue_number`,
      )
      .bind(keys, repo, number, moves),
  )
  const results = await db.batch(statements)
  const doneCount = merges && autoStatus && record ? results.at(-3)!.results.length : 0
  return { linked: results.at(-1)!.results.length, done: doneCount }
}

export async function githubWebhook(request: Request, env: Env): Promise<Response> {
  const db = env.DB
  const app = await getApp(db)
  // The app's own secret (Settings → GitHub), or a repository webhook's (GITHUB_WEBHOOK_SECRET). Fails closed, like
  // sign-in: without either no delivery can be checked.
  const secrets = [app?.webhookSecret, env.GITHUB_WEBHOOK_SECRET].filter((secret): secret is string => Boolean(secret))
  if (!secrets.length) return error(503, "The GitHub link isn't set up on this server")
  const bytes = new Uint8Array(await request.arrayBuffer())
  const signature = request.headers.get('x-hub-signature-256')
  if (!(await Promise.all(secrets.map((secret) => verifySignature(secret, bytes, signature)))).includes(true)) {
    return error(401, "The signature doesn't match")
  }
  const event = request.headers.get('x-github-event') ?? ''
  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    body = undefined
  }
  const settled = ({ repo, repoId }: { repo: string; repoId: number }) => settleRepo(db, repo, repoId, timeAt(body, 'repository', 'updated_at'))
  // Settings → GitHub can turn moving issues off; without an app (a repository webhook) it's on.
  const autoStatus = app?.autoStatus !== 0

  switch (event) {
    case 'pull_request': {
      const parsed = parsePullRequestEvent(body, await projectKeys(db))
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      parsed.value.repo = await settled(parsed.value)
      const stored = await storePullRequest(db, parsed.value, { record: true, autoStatus, changedAt: timeAt(body, 'pull_request', 'updated_at') })
      // Checks can finish before the delivery that moves the PR to their commit.
      await recordChecks(db, parsed.value.repo, parsed.value.headSha).run()
      return Response.json(stored)
    }

    // Each reviewer's latest review. An approval or a change request is recorded on the issues the PR mentions, and
    // tells the PR's author, when their GitHub account is linked, through the event's mentions. One older than the
    // reviewer's last, one said again, and one already dismissed change nothing.
    case 'pull_request_review': {
      const parsed = parseReviewEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { number, reviewer, reviewerId, bot, state } = parsed.value
      const repo = await settled(parsed.value)
      const id = idAt(body, 'review', 'id')
      const rules = state !== 'commented'
      return retryRefused(async () => {
        const row = '(SELECT json_array(state, review_id) FROM pull_request_reviews WHERE repo = ? AND pr_number = ? AND reviewer_id = ?)'
        const { before } = (await db.prepare(`SELECT ${row} AS before`).bind(repo, number, reviewerId).first<{ before: string | null }>())!
        const [oldState, oldId] = before ? (JSON.parse(before) as [string, number | null]) : []
        // A comment after a dismissal keeps the dismissed review's id, so that review can't come back either.
        if (rules && id && oldId && (id < oldId || (id === oldId && (state === oldState || oldState === 'dismissed' || oldState === 'commented')))) {
          return done()
        }
        const pr = await db
          .prepare(
            `SELECT title, url, (SELECT json_array(id) FROM users WHERE github_id = pull_requests.author_id) AS author FROM pull_requests WHERE repo = ? AND number = ?`,
          )
          .bind(repo, number)
          .first<{ title: string; url: string; author: string | null }>()
        const statements = [
          refuseWhen(db, `${row} IS NOT ?`, repo, number, reviewerId, before),
          db
            .prepare(
              `INSERT INTO pull_request_reviews (repo, pr_number, reviewer_id, reviewer, reviewer_bot, state, review_id) VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (repo, pr_number, reviewer_id) DO UPDATE SET reviewer = excluded.reviewer, reviewer_bot = excluded.reviewer_bot, updated_at = ${now},
               review_id = coalesce(excluded.review_id, review_id),
               state = CASE WHEN excluded.state = 'commented' AND state IN ('approved', 'changes_requested') THEN state ELSE excluded.state END`,
            )
            .bind(repo, number, reviewerId, reviewer, Number(bot), state, rules ? id : null),
        ]
        if (pr && (state === 'approved' || state === 'changes_requested')) {
          statements.push(
            db
              .prepare(
                `INSERT INTO issue_events (issue_number, kind, to_value, mentions)
               SELECT issue_number, 'pr-review', ?, ? FROM issue_pull_requests WHERE repo = ? AND pr_number = ?`,
              )
              .bind(JSON.stringify({ repo, number, title: pr.title, url: pr.url, state, reviewer }), pr.author, repo, number),
          )
        }
        await db.batch(statements)
        return done()
      })
    }

    // A finished run stays finished: its start arriving after it is late, unless the same run was started again since.
    case 'check_run': {
      const parsed = parseCheckRunEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { id, headSha, name, status, conclusion, url, startedAt, completedAt } = parsed.value
      const repo = await settled(parsed.value)
      await db.batch([
        db
          .prepare(
            `INSERT INTO check_runs (id, repo, head_sha, name, status, conclusion, url, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, status = excluded.status, conclusion = excluded.conclusion, url = excluded.url,
               started_at = excluded.started_at, completed_at = excluded.completed_at, updated_at = ${now}
             WHERE status <> 'completed' OR CASE WHEN excluded.status = 'completed'
               THEN coalesce(excluded.completed_at >= completed_at, 1) ELSE excluded.started_at > completed_at END`,
          )
          .bind(id, repo, headSha, name, status, conclusion, url, startedAt, completedAt),
        recordChecks(db, repo, headSha),
      ])
      return done()
    }

    case 'status': {
      const parsed = parseStatusEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      const { sha, context, state, url } = parsed.value
      const repo = await settled(parsed.value)
      await db.batch([
        db
          .prepare(
            `INSERT INTO commit_statuses (repo, sha, context, state, url, status_id) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (repo, sha, context) DO UPDATE SET state = excluded.state, url = excluded.url, status_id = excluded.status_id, updated_at = ${now}
             WHERE coalesce(excluded.status_id >= status_id, 1)`,
          )
          .bind(repo, sha, context, state, url, idAt(body, 'id')),
        recordChecks(db, repo, sha),
      ])
      return done()
    }

    // Only commits that mention an issue are kept, each linked to the issues it names.
    case 'push': {
      const parsed = parsePushEvent(body, await projectKeys(db))
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { commits } = parsed.value
      const repo = await settled(parsed.value)
      const statements = commits
        .filter((commit) => commit.keys.length)
        .flatMap((commit) => [
          db
            .prepare('INSERT INTO commits (repo, sha, message, url, author) VALUES (?, ?, ?, ?, ?) ON CONFLICT (repo, sha) DO NOTHING')
            .bind(repo, commit.sha, commit.message, commit.url, commit.author),
          db
            .prepare(`INSERT OR IGNORE INTO issue_commits (issue_number, repo, sha) SELECT number, ?2, ?3 FROM (${mentioned()})`)
            .bind(JSON.stringify(commit.keys), repo, commit.sha),
        ])
      if (statements.length) await db.batch(statements)
      return done()
    }

    // Where the app is installed, and which repositories it sees.
    case 'installation':
    case 'installation_repositories': {
      const parsed = parseInstallationEvent(event, body)
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { action, installation, added, removed } = parsed.value
      if (action === 'deleted') {
        await db.batch([
          db.prepare('DELETE FROM github_repos WHERE installation_id = ?').bind(installation.id),
          db.prepare('DELETE FROM github_installations WHERE id = ?').bind(installation.id),
        ])
        return done()
      }
      await db.batch([
        ...storeInstallation(db, installation, added),
        ...removed.map((repo) => db.prepare('DELETE FROM github_repos WHERE id = ?').bind(repo.id)),
      ])
      return done()
    }

    // The ping GitHub sends when the webhook is added, or an event Tack doesn't read.
    default:
      return done()
  }
}
