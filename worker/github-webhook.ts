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
import { getApp } from './github-app'
import { checksOf, keyOf, now } from './sql'

const error = (status: number, message: string) => Response.json({ error: message }, { status })
const done = () => new Response(null, { status: 204 })

// Every project key, current or former: a PR named before a project's key changed still finds its issues.
export const projectKeys = async (db: D1Database) =>
  (await db.prepare('SELECT key FROM projects UNION SELECT key FROM project_former_keys').all<{ key: string }>()).results.map((one) => one.key)

// The issues a JSON list of keys (?1, or the parameter given) names, by their key or one they had before a move.
const mentioned = (list = '?1') => `SELECT number FROM issues WHERE ${keyOf('issues')} IN (SELECT value FROM json_each(${list}))
  UNION SELECT issue_number FROM issue_former_keys WHERE key IN (SELECT value FROM json_each(${list}))`
const open = "status NOT IN ('done', 'canceled')"

// Records pr-checks on the issues each open pull request at this head commit mentions, when its combined checks are
// failing or passing and the last pr-checks for that PR and commit on the issue said otherwise: once per change, so a
// redelivery, another check finishing or a rerun that ends the same way records nothing. The notify_event trigger tells
// the assignee, which also wakes an agent's MCP wait.
const recordChecks = (db: D1Database, repo: string, sha: string) =>
  db
    .prepare(
      `INSERT INTO issue_events (issue_number, kind, to_value)
       SELECT link.issue_number, 'pr-checks', json_object('repo', pr.repo, 'number', pr.number, 'title', pr.title, 'url', pr.url, 'checks', pr.checks, 'sha', pr.head_sha)
       FROM (SELECT repo, number, title, url, head_sha, ${checksOf('pull_requests')} AS checks FROM pull_requests WHERE repo = ?1 AND head_sha = ?2 AND state = 'open') pr
       JOIN issue_pull_requests link ON link.repo = pr.repo AND link.pr_number = pr.number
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
export async function storePullRequest(db: D1Database, pr: PullRequestEvent, { record, autoStatus }: { record: boolean; autoStatus: boolean }) {
  const { action, repo, repoId, number, title, url, state, draft, headSha, author, authorId } = pr
  const [keys, moves] = [JSON.stringify(pr.keys), JSON.stringify(pr.moves)]
  const json = JSON.stringify({ repo, number, title, url })
  const linked = 'SELECT issue_number FROM issue_pull_requests WHERE repo = ?2 AND pr_number = ?3'
  const target = state !== 'open' ? null : draft ? 'in-progress' : 'in-review'
  const from = target === 'in-progress' ? "('backlog', 'todo')" : "('backlog', 'todo', 'in-progress')"
  // An issue moves when the PR changed stage, or when this delivery is the first to move it.
  const moving = `number IN (${mentioned()}) AND status IN ${from} AND (?5 OR number NOT IN (${linked} AND moves = 1))`
  const statements = [
    db
      .prepare(
        `INSERT INTO pull_requests (repo, number, title, url, state, author, repo_id, draft, head_sha, author_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (repo, number) DO UPDATE SET title = excluded.title, url = excluded.url, state = excluded.state, author = excluded.author,
           repo_id = excluded.repo_id, draft = excluded.draft, head_sha = excluded.head_sha, author_id = excluded.author_id, updated_at = ${now}`,
      )
      .bind(repo, number, title, url, state, author, repoId, Number(draft), headSha, authorId),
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
          .bind(moves, repo, number, moved, Number(stages.includes(action))),
        db
          .prepare(`UPDATE issues SET status = ?4, updated_at = ${now} WHERE ${moving}`)
          .bind(moves, repo, number, target, Number(stages.includes(action))),
      )
    }
    if (action === 'closed' && state === 'closed') {
      statements.push(
        db.prepare(`INSERT INTO issue_events (issue_number, kind, to_value) SELECT number, 'pr-closed', ?2 FROM (${mentioned()})`).bind(keys, json),
      )
    }
    if (action === 'closed' && state === 'merged' && autoStatus) {
      statements.push(
        db
          .prepare(
            `INSERT INTO issue_events (issue_number, kind, from_value, to_value) SELECT number, 'pr-merged', status, ?2 FROM issues WHERE number IN (${mentioned()}) AND ${open}`,
          )
          .bind(moves, json),
        db
          .prepare(`UPDATE issues SET status = 'done', updated_at = ${now} WHERE number IN (${mentioned()}) AND ${open} RETURNING number`)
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
  const doneCount = action === 'closed' && state === 'merged' && autoStatus && record ? results.at(-3)!.results.length : 0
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
  // Settings → GitHub can turn moving issues off; without an app (a repository webhook) it's on.
  const autoStatus = app?.autoStatus !== 0

  switch (event) {
    case 'pull_request': {
      const parsed = parsePullRequestEvent(body, await projectKeys(db))
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const stored = await storePullRequest(db, parsed.value, { record: true, autoStatus })
      // Checks can finish before the delivery that moves the PR to their commit.
      await recordChecks(db, parsed.value.repo, parsed.value.headSha).run()
      return Response.json(stored)
    }

    // Each reviewer's latest review. An approval or a change request is recorded on the issues the PR mentions, and
    // tells the PR's author, when their GitHub account is linked, through the event's mentions.
    case 'pull_request_review': {
      const parsed = parseReviewEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { repo, number, reviewer, reviewerId, bot, state } = parsed.value
      const pr = await db
        .prepare(
          `SELECT title, url, (SELECT json_array(id) FROM users WHERE github_id = pull_requests.author_id) AS author FROM pull_requests WHERE repo = ? AND number = ?`,
        )
        .bind(repo, number)
        .first<{ title: string; url: string; author: string | null }>()
      const statements = [
        db
          .prepare(
            `INSERT INTO pull_request_reviews (repo, pr_number, reviewer_id, reviewer, reviewer_bot, state) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (repo, pr_number, reviewer_id) DO UPDATE SET reviewer = excluded.reviewer, reviewer_bot = excluded.reviewer_bot, updated_at = ${now},
               state = CASE WHEN excluded.state = 'commented' AND state IN ('approved', 'changes_requested') THEN state ELSE excluded.state END`,
          )
          .bind(repo, number, reviewerId, reviewer, Number(bot), state),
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
    }

    case 'check_run': {
      const parsed = parseCheckRunEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { id, repo, headSha, name, status, conclusion, url, startedAt, completedAt } = parsed.value
      await db.batch([
        db
          .prepare(
            `INSERT INTO check_runs (id, repo, head_sha, name, status, conclusion, url, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, status = excluded.status, conclusion = excluded.conclusion, url = excluded.url,
               started_at = excluded.started_at, completed_at = excluded.completed_at, updated_at = ${now}`,
          )
          .bind(id, repo, headSha, name, status, conclusion, url, startedAt, completedAt),
        recordChecks(db, repo, headSha),
      ])
      return done()
    }

    case 'status': {
      const parsed = parseStatusEvent(body)
      if (!parsed.ok) return error(400, parsed.error)
      const { repo, sha, context, state, url } = parsed.value
      await db.batch([
        db
          .prepare(
            `INSERT INTO commit_statuses (repo, sha, context, state, url) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (repo, sha, context) DO UPDATE SET state = excluded.state, url = excluded.url, updated_at = ${now}`,
          )
          .bind(repo, sha, context, state, url),
        recordChecks(db, repo, sha),
      ])
      return done()
    }

    // Only commits that mention an issue are kept, each linked to the issues it names.
    case 'push': {
      const parsed = parsePushEvent(body, await projectKeys(db))
      if (!parsed.ok) return error(400, parsed.error)
      if (!parsed.value) return done()
      const { repo, commits } = parsed.value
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

    // Where the app is installed, and which repositories it sees. A repository that goes loses its project link.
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
        db
          .prepare(
            'INSERT INTO github_installations (id, account, account_type) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET account = excluded.account, account_type = excluded.account_type',
          )
          .bind(installation.id, installation.account, installation.accountType),
        ...added.map((repo) =>
          db
            .prepare(
              `INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (?, ?, ?, ?)
               ON CONFLICT (id) DO UPDATE SET installation_id = excluded.installation_id, full_name = excluded.full_name, private = excluded.private`,
            )
            .bind(repo.id, installation.id, repo.fullName, Number(repo.private)),
        ),
        ...removed.map((repo) => db.prepare('DELETE FROM github_repos WHERE id = ?').bind(repo.id)),
      ])
      return done()
    }

    // The ping GitHub sends when the webhook is added, or an event Tack doesn't read.
    default:
      return done()
  }
}
