import type { CommentMatch } from '@/data/comment-search'
import { type Issue, isCompleted } from '@/data/issues'
import { excerpt, holds, searchableText } from '@/design-system/search-text'

// Few enough that the palette's actions stay in view; a longer query narrows them.
export const searchLimit = 8

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

// The issue's first comment in `comments` (the server's matches, newest first) whose words hold the text.
const commentHolding = (issue: Issue, query: string, comments: CommentMatch[]) =>
  comments.find((comment) => comment.issueNumber === issue.number && holds(searchableText(comment.body), query))

// How well an issue matches: 0 its key (WEB-3, web3), 1 its number (3), the start of its key (web1 for WEB-12) or its
// project's key alone (web), 2 its title holding the text, 3 its description's words holding it (not a link's address
// or Markdown's marks), 4 a comment's words holding it. Undefined when it doesn't match.
function rank(issue: Issue, query: string, comments: CommentMatch[]): number | undefined {
  const typed = squash(query)
  const keys = [issue.key, ...issue.formerKeys].map(squash)
  if (typed && keys.includes(typed)) return 0
  if (typed && squash(issue.key.split('-')[0]!) === typed) return 1
  if (/\d/.test(typed) && (issue.key.split('-')[1] === typed || keys.some((key) => key.startsWith(typed)))) return 1
  if (holds(issue.title, query)) return 2
  if (holds(searchableText(issue.description), query)) return 3
  if (commentHolding(issue, query, comments)) return 4
  return undefined
}

// The words around where the description or a comment matched, for an issue found only there; undefined for the
// others, whose key or title shows why they're listed.
export function matchDetail(issue: Issue, query: string, comments: CommentMatch[] = []): string | undefined {
  const score = rank(issue, query, comments)
  if (score === 3) return excerpt(searchableText(issue.description), query)
  if (score === 4) return excerpt(searchableText(commentHolding(issue, query, comments)!.body), query)
  return undefined
}

// The issues the palette lists for its search text: best match first, done and canceled after the open ones.
export function searchIssues(issues: Issue[], query: string, comments: CommentMatch[] = []): Issue[] {
  if (!query.trim()) return []
  return issues
    .flatMap((issue) => {
      const score = rank(issue, query, comments)
      return score === undefined ? [] : [{ issue, score: score * 2 + (isCompleted(issue) ? 1 : 0) }]
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, searchLimit)
    .map(({ issue }) => issue)
}
