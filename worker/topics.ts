// What the server's push (worker/changes.ts) tells the open tabs, shared with the app's src/data/live.ts.

// An issue's number, or the issue list (with labels, projects and people, and every issue shown), documents, or the Inbox.
export type Topic = number | 'issues' | 'documents' | 'inbox'
// tab: the x-tack-tab header of the request that made the change, so that tab skips it; null for MCP and GitHub.
export type Change = { tab: string | null; topics: Topic[] }

// What a write to this path changed, for the tabs' stores. Sign-in, uploads (shown only once text uses them), invites
// and the rest of Settings change nothing a store holds.
export function topicsOf(path: string): Topic[] {
  const relation = path.match(/^\/api\/issues\/(\d+)\/relations\/(\d+)$/)
  if (relation) return [Number(relation[1]), Number(relation[2])]
  const issue = path.match(/^\/api\/issues\/(\d+)(\/|$)/)
  if (issue) return [Number(issue[1])]
  if (path.startsWith('/api/import')) return ['issues', 'documents']
  if (/^\/api\/(issues|labels|projects|members|agents|github)(\/|$)/.test(path) || /^\/api\/account(\/avatar)?$/.test(path)) return ['issues']
  if (/^\/api\/documents(\/|$)/.test(path)) return ['documents']
  if (/^\/api\/inbox(\/|$)/.test(path)) return ['inbox']
  return []
}
