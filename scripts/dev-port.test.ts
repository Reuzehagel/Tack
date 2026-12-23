import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { claimPort, worktreePorts } from './dev-port.ts'
import { checkoutOn } from './dev-worktree.ts'

let locks: string
beforeEach(() => (locks = mkdtempSync(join(tmpdir(), 'dev-port-'))))
afterEach(() => rmSync(locks, { recursive: true }))

const lock = 'dev-port-5174'
const holder = () => readFileSync(join(locks, lock), 'utf8')

test('a free port is claimed, and stays claimed for the same checkout', () => {
  expect(claimPort(locks, '/a', ['/a'], 5174)).toBe(true)
  expect(holder()).toBe('/a')
  expect(claimPort(locks, '/a', ['/a'], 5174)).toBe(true)
})

test("another live checkout's port isn't claimed", () => {
  claimPort(locks, '/a', ['/a', '/b'], 5174)
  expect(claimPort(locks, '/b', ['/a', '/b'], 5174)).toBe(false)
  expect(holder()).toBe('/a')
})

test('a lock still being written is left alone', () => {
  writeFileSync(join(locks, lock), '')
  expect(claimPort(locks, '/b', ['/b'], 5174)).toBe(false)
})

test("a removed checkout's lock is taken over", () => {
  claimPort(locks, '/gone', ['/gone'], 5174)
  expect(claimPort(locks, '/b', ['/b'], 5174)).toBe(true)
  expect(holder()).toBe('/b')
})

test('a stale lock another setup is taking over is left to it', () => {
  claimPort(locks, '/gone', ['/gone'], 5174)
  writeFileSync(join(locks, `${lock}.takeover`), '/c')
  expect(claimPort(locks, '/b', ['/b', '/c'], 5174)).toBe(false)
  expect(holder()).toBe('/gone')
})

test('every worktree port has its launch config', () => {
  const launch = JSON.parse(readFileSync(new URL('../.claude/launch.json', import.meta.url), 'utf8'))
  for (const port of worktreePorts)
    expect(launch.configurations).toContainEqual({
      name: `tack-${port}`,
      runtimeExecutable: 'node',
      runtimeArgs: ['scripts/dev-worktree.ts', String(port)],
      port,
    })
})

test("a port's server runs in the checkout whose .dev-port holds it", () => {
  const [main, a, b] = ['main', 'a', 'b'].map((name) => join(locks, name)) as [string, string, string]
  for (const checkout of [main, a, b]) mkdirSync(checkout)
  writeFileSync(join(a, '.dev-port'), '5174\n')
  writeFileSync(join(b, '.dev-port'), '5175\n')
  expect(checkoutOn(5175, [main, a, b])).toBe(b)
})

test('a port no checkout holds is refused, not run from the main checkout', () => {
  expect(() => checkoutOn(5174, [locks, join(locks, 'removed')])).toThrow('No checkout holds port 5174')
})
