import { expect, test } from 'vitest'
import { branchName } from './copy'

test("a branch name is the key and the title's words, lowercase, hyphenated and cut at a word", () => {
  expect(branchName({ key: 'TCK-12', title: 'Fix the login page' })).toBe('tck-12-fix-the-login-page')
  expect(branchName({ key: 'WEB-3', title: 'Café: “naïve” résumé — 2 bugs!' })).toBe('web-3-cafe-naive-resume-2-bugs')
  expect(branchName({ key: 'TCK-1', title: '🙂 ✨' })).toBe('tck-1')
  const long = branchName({ key: 'TCK-1', title: 'word '.repeat(40) })
  expect(long.length).toBeLessThanOrEqual(60)
  expect(long).toMatch(/^tck-1(-word)+$/)
})
