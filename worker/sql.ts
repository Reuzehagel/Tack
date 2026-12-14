// SQL pieces the routes (index.ts) and the GitHub webhook (github-webhook.ts) share.

// An issue's key: its project's key and its number in that project (migration 0013).
export const keyOf = (issues: string) => `(SELECT key FROM projects WHERE id = ${issues}.project_id) || '-' || ${issues}.key_number`

export const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
