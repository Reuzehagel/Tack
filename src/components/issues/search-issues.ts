import { type Issue, isCompleted } from '@/data/issues'

// Few enough that the palette's actions stay in view; a longer query narrows them.
export const searchLimit = 8

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

// How well an issue matches: 0 its key (WEB-3, web3), 1 its number (3), the start of its key (web1 for WEB-12) or its
// project's key alone (web), 2 its title holding the text. Undefined when it doesn't match.
function rank(issue: Issue, query: string): number | undefined {
  const typed = squash(query)
  const keys = [issue.key, ...issue.formerKeys].map(squash)
  if (typed && keys.includes(typed)) return 0
  if (typed && squash(issue.key.split('-')[0]!) === typed) return 1
  if (/\d/.test(typed) && (issue.key.split('-')[1] === typed || keys.some((key) => key.startsWith(typed)))) return 1
  if (issue.title.toLowerCase().includes(query.trim().toLowerCase())) return 2
  return undefined
}

// The issues the palette lists for its search text: best match first, done and canceled after the open ones.
// Every match also passes the palette's fuzzy filter, given a label holding the key and title and its former keys as keywords.
export function searchIssues(issues: Issue[], query: string): Issue[] {
  if (!query.trim()) return []
  return issues
    .flatMap((issue) => {
      const score = rank(issue, query)
      return score === undefined ? [] : [{ issue, score: score * 2 + (isCompleted(issue) ? 1 : 0) }]
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, searchLimit)
    .map(({ issue }) => issue)
}
