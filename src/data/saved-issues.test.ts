import { beforeEach, expect, test, vi } from 'vitest'

// The browser's storage, which node has none of.
const stored = vi.hoisted(() => new Map<number, unknown>())
vi.mock('idb-keyval', () => ({
  createStore: () => 'store',
  values: async () => [...stored.values()],
  setMany: async (entries: [number, unknown][]) => entries.forEach(([id, part]) => stored.set(id, part)),
  delMany: async (ids: number[]) => ids.forEach((id) => stored.delete(id)),
  clear: async () => stored.clear(),
}))

const part = (id: number, version = 'a') => ({ id, version, issues: [{ number: id * 100 }] })
let saved: typeof import('./saved-issues')

beforeEach(async () => {
  stored.clear()
  vi.resetModules()
  vi.stubGlobal('indexedDB', {})
  saved = await import('./saved-issues')
})

test('a load’s parts come back on the next visit, without the ones that went', async () => {
  const first = Array.from({ length: 12 }, (_, id) => part(id))
  saved.saveParts([], first)
  const next = [...first.slice(0, 10), part(10, 'b')]
  saved.saveParts(first, next)
  await vi.waitFor(async () => expect(await saved.savedParts()).toEqual(next))
})

test('signing out leaves nothing, not even from a save still under way', async () => {
  saved.saveParts(
    [],
    Array.from({ length: 50 }, (_, id) => part(id)),
  )
  await saved.forgetParts()
  saved.saveParts([], [part(1)])
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(stored.size).toBe(0)
})

test('without storage there is nothing to read or save', async () => {
  vi.resetModules()
  vi.stubGlobal('indexedDB', undefined)
  const without = await import('./saved-issues')
  without.saveParts([], [part(1)])
  await without.forgetParts()
  expect(await without.savedParts()).toEqual([])
  expect(without.canSave).toBe(false)
})
