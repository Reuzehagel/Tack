// SQL pieces the routes (worker/routes/) and the GitHub webhook (github-webhook.ts) share.

// An issue's key: its project's key and its number in that project (migration 0013).
export const keyOf = (issues: string) => `(SELECT key FROM projects WHERE id = ${issues}.project_id) || '-' || ${issues}.key_number`

// The checks on a pull request's head commit: failing when the latest run of any check or any status failed, running
// while one hasn't finished, passing once there's any and all passed, else null. A rerun's newer run of a check
// replaces the older one.
export const checksOf = (pr: string) =>
  `(SELECT CASE WHEN sum(failing) > 0 THEN 'failing' WHEN sum(running) > 0 THEN 'running' WHEN count(*) > 0 THEN 'passing' END FROM (
    SELECT conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure') AS failing, status <> 'completed' AS running
      FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${pr}.repo AND head_sha = ${pr}.head_sha GROUP BY name)
    UNION ALL SELECT state IN ('failure', 'error'), state = 'pending' FROM commit_statuses WHERE repo = ${pr}.repo AND sha = ${pr}.head_sha))`

export const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
