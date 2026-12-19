// The pull requests and commits GitHub sent Tack (github-webhook.ts): on an issue, and the Reviews page.
import { checksOf } from '../sql'
import { type Route } from './table'

// A pull request's draft flag, its reviews (changes requested wins over approved, as on GitHub), each reviewer whose
// review stands (oldest first, as JSON, with the Tack person whose linked GitHub account it is) and the checks on its
// head commit (checksOf). A reviewer is a bot as GitHub's review said (reviewer_bot).
const prColumns = (pr: string) => `${pr}.draft = 1 AS draft,
  (SELECT CASE WHEN max(state = 'changes_requested') THEN 'changes_requested' WHEN max(state = 'approved') THEN 'approved' END
    FROM pull_request_reviews WHERE repo = ${pr}.repo AND pr_number = ${pr}.number) AS review,
  (SELECT json_group_array(json_object('login', reviewer, 'state', state, 'bot', json(CASE WHEN reviewer_bot THEN 'true' ELSE 'false' END),
      'userId', (SELECT id FROM users WHERE github_id = reviewer_id)))
    FROM (SELECT * FROM pull_request_reviews WHERE repo = ${pr}.repo AND pr_number = ${pr}.number AND state <> 'dismissed' ORDER BY updated_at, reviewer_id)) AS reviewers,
  ${checksOf(pr)} AS checks`

// Each check on a pull request's head commit, read by the same rules as `checks` (the latest run of each check, and the
// statuses), as JSON { name, state, url, startedAt, completedAt }: failing first, then running, then passing, by name.
const checkListOf = (
  pr: string,
) => `(SELECT json_group_array(json_object('name', name, 'state', state, 'url', url, 'startedAt', started_at, 'completedAt', completed_at))
  FROM (SELECT * FROM (
    SELECT name, CASE WHEN conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure') THEN 'failing'
        WHEN status <> 'completed' THEN 'running' ELSE 'passing' END AS state, url, started_at, completed_at
      FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${pr}.repo AND head_sha = ${pr}.head_sha GROUP BY name)
    UNION ALL SELECT context, CASE WHEN state IN ('failure', 'error') THEN 'failing' WHEN state = 'pending' THEN 'running' ELSE 'passing' END, url, NULL, NULL
      FROM commit_statuses WHERE repo = ${pr}.repo AND sha = ${pr}.head_sha)
    ORDER BY CASE state WHEN 'failing' THEN 0 WHEN 'running' THEN 1 ELSE 2 END, name))`

// The Tack person whose linked GitHub account wrote a pull request (Preferences → Connections), or null.
const authorOf = (pr: string) => `(SELECT id FROM users WHERE github_login = ${pr}.author COLLATE NOCASE)`

export const pullRequestRoutes: Route[] = [
  // The pull requests that mention the issue now, most recently updated first; fixes when the PR moves it.
  [
    'GET',
    /^\/api\/issues\/(\d+)\/pull-requests$/,
    async ({ db, params }) => {
      const { results } = await db
        .prepare(
          `SELECT pull_requests.repo, number, title, url, state, author, ${authorOf('pull_requests')} AS authorId, ${prColumns('pull_requests')}, link.moves AS fixes,
             ${checkListOf('pull_requests')} AS checkList
           FROM pull_requests JOIN issue_pull_requests AS link ON link.repo = pull_requests.repo AND link.pr_number = pull_requests.number
           WHERE link.issue_number = ? ORDER BY pull_requests.updated_at DESC, number DESC`,
        )
        .bind(Number(params[0]))
        .all<{ draft: number; reviewers: string; fixes: number; checkList: string }>()
      return Response.json(
        results.map((pr) => ({
          ...pr,
          draft: pr.draft === 1,
          reviewers: JSON.parse(pr.reviewers) as unknown,
          fixes: pr.fixes === 1,
          checkList: JSON.parse(pr.checkList) as unknown,
        })),
      )
    },
  ],

  // The commits pushed to a branch whose message mentions the issue, newest first.
  [
    'GET',
    /^\/api\/issues\/(\d+)\/commits$/,
    async ({ db, params }) => {
      const { results } = await db
        .prepare(
          `SELECT commits.repo, commits.sha, message, url, author, (SELECT id FROM users WHERE github_login = commits.author COLLATE NOCASE) AS authorId,
             pushed_at AS pushedAt FROM commits JOIN issue_commits AS link ON link.repo = commits.repo AND link.sha = commits.sha
           WHERE link.issue_number = ? ORDER BY pushed_at DESC LIMIT 50`,
        )
        .bind(Number(params[0]))
        .all()
      return Response.json(results)
    },
  ],

  // The Reviews page: the 300 pull requests GitHub changed last, from every repository, each with the issues it mentions.
  [
    'GET',
    '/api/pull-requests',
    async ({ db }) => {
      const { results } = await db
        .prepare(
          `SELECT pr.repo, pr.number, pr.title, pr.url, pr.state, pr.author, ${authorOf('pr')} AS authorId, ${prColumns('pr')}, pr.updated_at AS updatedAt,
             (SELECT json_group_array(link.issue_number) FROM issue_pull_requests AS link WHERE link.repo = pr.repo AND link.pr_number = pr.number) AS issues
           FROM pull_requests AS pr ORDER BY pr.updated_at DESC, pr.number DESC LIMIT 300`,
        )
        .all<{ issues: string; draft: number; reviewers: string }>()
      return Response.json(
        results.map((pr) => ({
          ...pr,
          draft: pr.draft === 1,
          reviewers: JSON.parse(pr.reviewers) as unknown,
          issues: JSON.parse(pr.issues) as number[],
        })),
      )
    },
  ],
]
