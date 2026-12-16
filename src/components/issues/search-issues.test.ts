import { expect, test } from 'vitest'
import type { Issue } from '@/data/issues'
import { matchDetail, searchIssues, searchLimit } from './search-issues'

const issue = (key: string, title: string, patch: Partial<Issue> = {}): Issue => ({
  number: 0,
  title,
  projectId: 1,
  key,
  formerKeys: [],
  description: '',
  status: 'todo',
  priority: 'none',
  assigneeId: null,
  parentNumber: null,
  dueDate: null,
  sortOrder: 0,
  relations: [],
  labels: [],
  documents: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  completedAt: null,
  ...patch,
})

const keys = (issues: Issue[]) => issues.map((i) => i.key)

const issues = [
  issue('WEB-12', 'Fix login redirect'),
  issue('WEB-3', 'Login button misaligned', { status: 'done' }),
  issue('API-3', 'Rate limit login attempts'),
  issue('API-1', 'Paginate issues'),
]

test('an exact key comes first, however it is typed', () => {
  for (const query of ['WEB-3', 'web3', 'web 3']) expect(keys(searchIssues(issues, query))[0]).toBe('WEB-3')
})

test('a bare number finds that number in every project, and a key prefix its longer keys', () => {
  expect(keys(searchIssues(issues, '3'))).toEqual(['API-3', 'WEB-3'])
  expect(keys(searchIssues(issues, 'web1'))).toEqual(['WEB-12'])
})

test("a project's key alone lists its issues, open ones first", () => {
  expect(keys(searchIssues(issues, 'web'))).toEqual(['WEB-12', 'WEB-3'])
  expect(keys(searchIssues(issues, 'API'))).toEqual(['API-3', 'API-1'])
})

test('title matches list open issues before done and canceled ones', () => {
  expect(keys(searchIssues(issues, 'LOGIN'))).toEqual(['WEB-12', 'API-3', 'WEB-3'])
})

test('a former key still finds the issue', () => {
  expect(keys(searchIssues([issue('API-4', 'Moved', { formerKeys: ['WEB-4'] })], 'web-4'))).toEqual(['API-4'])
})

test('an empty query lists nothing, and results stop at the limit', () => {
  expect(searchIssues(issues, '  ')).toEqual([])
  const many = Array.from({ length: 20 }, (_, i) => issue(`WEB-${i + 20}`, 'Same title'))
  expect(searchIssues(many, 'same')).toHaveLength(searchLimit)
})

test('a description holding the text finds its issue after title matches, and says where', () => {
  const found = [
    ...issues,
    issue('API-7', 'Sessions expire early', { description: 'After the **login** page loads, the cookie is gone.' }),
    issue('API-8', 'Docs', { description: 'See [the guide](https://example.com/login-help).' }),
  ]
  expect(keys(searchIssues(found, 'login'))).toEqual(['WEB-12', 'API-3', 'WEB-3', 'API-7'])
  // Markdown's marks don't split the words, and a link's address isn't text anyone reads.
  expect(keys(searchIssues(found, 'the login page'))).toEqual(['API-7'])
  expect(matchDetail(found.at(-2)!, 'cookie')).toBe('…loads, the cookie is gone.')
  expect(matchDetail(found[0]!, 'login')).toBeUndefined()
})

test("a comment holding the text finds its issue after description matches, and says where, in the newest one's words", () => {
  const found = [
    issue('API-7', 'Sessions expire early', { number: 7, description: 'The cookie is gone.' }),
    issue('API-9', 'Slow board', { number: 9 }),
    issue('API-10', 'Old', { number: 10, status: 'done' }),
  ]
  const comments = [
    { issueNumber: 9, body: 'Profiled it: the **cookie** parser runs on every render of the board.' },
    { issueNumber: 9, body: 'An older cookie note' },
    { issueNumber: 10, body: 'Cookie fixed' },
    { issueNumber: 7, body: 'cookie here too' },
    { issueNumber: 11, body: 'cookie on an issue not loaded' },
    { issueNumber: 7, body: 'See [this](https://example.com/sessions)' },
  ]
  expect(keys(searchIssues(found, 'cookie', comments))).toEqual(['API-7', 'API-9', 'API-10'])
  expect(matchDetail(found[1]!, 'cookie', comments)).toBe('…it: the cookie parser runs on every render of the board.')
  // Found by its description, which the detail shows; a comment's link address isn't text anyone reads.
  expect(matchDetail(found[0]!, 'cookie', comments)).toBe('The cookie is gone.')
  expect(searchIssues(found, 'example.com', comments)).toEqual([])
})
