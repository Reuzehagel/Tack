import { expect, test } from 'vitest'
import { type Check, runChecks } from './smoke.ts'

test('every failed check gets a line, and the ones after it still run', async () => {
  const lines: string[] = []
  const checks: Check[] = [
    ['one', async () => {}],
    ['two', () => Promise.reject(new Error('the title is "a", not "b"'))],
    ['three', async () => {}],
  ]
  expect(await runChecks(checks, 5000, (line) => lines.push(line))).toEqual(['two: the title is "a", not "b"'])
  expect(lines.map((line) => line.replace(/ \([\d.]+s\)/, ''))).toEqual(['ok     one', 'FAILED two: the title is "a", not "b"', 'ok     three'])
})

test('a check that hangs ends the list, and the rest count as failed', async () => {
  let ran = false
  const checks: Check[] = [
    ['one', () => new Promise(() => {})],
    ['two', async () => void (ran = true)],
  ]
  expect(await runChecks(checks, 20, () => {})).toEqual(['one: still going after 0.02 s', 'two: not run, after the one that hung'])
  expect(ran).toBe(false)
})
