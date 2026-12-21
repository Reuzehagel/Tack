// SQL pieces shared across worker/.

// An issue's key: its project's key and its number in that project (migration 0013).
export const keyOf = (issues: string) => `(SELECT key FROM projects WHERE id = ${issues}.project_id) || '-' || ${issues}.key_number`

// Each check on a pull request's head commit, as name, state, url, started_at and completed_at: the latest run of each
// check (a rerun's newer run replaces the older one) and every commit status.
export const checkRows = (
  pr: string,
) => `SELECT name, CASE WHEN conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure') THEN 'failing'
      WHEN status <> 'completed' THEN 'running' ELSE 'passing' END AS state, url, started_at, completed_at
    FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${pr}.repo AND head_sha = ${pr}.head_sha GROUP BY name)
  UNION ALL SELECT context, CASE WHEN state IN ('failure', 'error') THEN 'failing' WHEN state = 'pending' THEN 'running' ELSE 'passing' END, url, NULL, NULL
    FROM commit_statuses WHERE repo = ${pr}.repo AND sha = ${pr}.head_sha`

// Those checks as one state: failing when any failed, running while one hasn't finished, passing once there's any and
// all passed, else null.
export const checksOf = (pr: string) =>
  `(SELECT CASE WHEN sum(state = 'failing') > 0 THEN 'failing' WHEN sum(state = 'running') > 0 THEN 'running' WHEN count(*) > 0 THEN 'passing' END
    FROM (${checkRows(pr)}))`

// An issue that isn't done or canceled. Triggers and the app name the same two (completed_at, isCompleted).
export const isOpenIssue = "status NOT IN ('done', 'canceled')"

// A question neither answered nor withdrawn: it holds its issue's merge and shows in the Inbox.
export const isOpenQuestion = 'answer_event_id IS NULL AND withdrawn_at IS NULL'

export const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
