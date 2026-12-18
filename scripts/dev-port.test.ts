import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { claimPort, worktreePorts } from './dev-port.ts'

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
  const names = launch.configurations.map((config: { name: string }) => config.name)
  for (const port of worktreePorts) expect(names).toContain(`tack-${port}`)
})
