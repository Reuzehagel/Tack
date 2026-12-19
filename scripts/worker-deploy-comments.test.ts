import { expect, test } from 'vitest'
import { deployComments, type Issue } from './worker-deploy-comments.ts'

const issue = (number: number, status: string, formerKeys: string[] = []): Issue => ({ number, key: `TCK-${number}`, formerKeys, status })
const [done, open, moved] = [issue(4, 'done'), issue(5, 'in-review'), issue(6, 'done', ['OLD-2'])]
const projects = [
  { key: 'TCK', formerKeys: ['OLD'] },
  { key: 'WEB', formerKeys: [] },
]

test('one comment per issue, its commit titles oldest first, open issues partly live', () => {
  const commits = [
    { message: 'Fix the redirect (TCK-4) (#10)\n\nAlso touches TCK-5.' },
    { message: 'Unrelated cleanup (#11)' },
    { message: 'Finish the redirect (TCK-4) (#12)' },
    { message: 'Rename a thing (OLD-2, TCK-6, WEB-1, NOPE-3) (#13)' },
  ]
  expect(deployComments(commits, [done, open, moved], projects, 'abc1234')).toEqual([
    { issue: done, body: 'Live on tack.utilo.dev since abc1234:\n\n- Fix the redirect (TCK-4) (#10)\n- Finish the redirect (TCK-4) (#12)' },
    { issue: open, body: '**Partly live** on tack.utilo.dev since abc1234:\n\n- Fix the redirect (TCK-4) (#10)' },
    { issue: moved, body: 'Live on tack.utilo.dev since abc1234:\n\n- Rename a thing (OLD-2, TCK-6, WEB-1, NOPE-3) (#13)' },
  ])
})

test('no commits name an issue, no comments', () => {
  const commits = [{ message: 'Bump a dependency' }, { message: 'pnpm shots takes /issues/tck-4 from Git Bash' }]
  expect(deployComments(commits, [done], projects, 'abc1234')).toEqual([])
})
