import { expect, test } from 'vitest'
import { contexts, pushedHeads, retryable } from './push-statuses.ts'

const a = 'a'.repeat(40)
const b = 'b'.repeat(40)
const zero = '0'.repeat(40)

test('posts for each pushed branch head once, not for tags or deletions', () => {
  const input = [
    `refs/heads/x ${a} refs/heads/x ${zero}`,
    `refs/heads/y ${a} refs/heads/y ${b}`,
    `refs/tags/deployed ${b} refs/tags/deployed ${zero}`,
    `(delete) ${zero} refs/heads/old ${b}`,
    '',
  ].join('\n')
  expect(pushedHeads(input)).toEqual([a])
})

test('a tree gets the check steps for a passed check and oracles for a passed full run', () => {
  expect(contexts(() => true)).toEqual(['typecheck', 'lint', 'format', 'tests', 'workerd', 'oracles'])
  expect(contexts((gate) => gate === 'check')).toEqual(['typecheck', 'lint', 'format', 'tests', 'workerd'])
  expect(contexts(() => false)).toEqual([])
})

test('retries only while GitHub has no such commit yet', () => {
  expect(retryable('gh: No commit found for SHA: abc (HTTP 422)')).toBe(true)
  expect(retryable('spawn gh ENOENT')).toBe(false)
  expect(retryable('gh: Bad credentials (HTTP 401)')).toBe(false)
})
