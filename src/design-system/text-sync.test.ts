// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AUTOSAVE_MS, type Saved, type SyncState, createTextSync } from './text-sync'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

// An editor stood in for by a plain string, and a server that answers when told to.
function start(value: string, key?: string) {
  const it = {
    text: value,
    state: 'idle' as SyncState,
    sent: [] as string[],
    bases: [] as string[],
    answers: [] as ((saved: Saved) => void)[],
  }
  const sync = createTextSync(
    value,
    {
      read: () => it.text,
      write: (text) => (it.text = text),
      commit: (text, base) => {
        it.sent.push(text)
        it.bases.push(base)
        return new Promise((resolve) => it.answers.push(resolve))
      },
      onState: (state) => (it.state = state),
    },
    key,
  )
  const answer = async (saved: Saved) => {
    it.answers.shift()!(saved)
    await vi.advanceTimersByTimeAsync(0)
  }
  const type = (text: string) => {
    it.text = text
    sync.edited()
  }
  return { it, sync, answer, type }
}

test('nothing typed, nothing saved, and someone else’s text shows (TCK-231)', () => {
  const { it, sync } = start('v1')
  sync.receive('v2')
  expect(it.text).toBe('v2')
  void sync.save()
  expect(it.sent).toEqual([])
})

test('a paragraph added by someone else joins what was typed', async () => {
  const { it, sync, answer, type } = start('v1')
  type('v1 typed')
  sync.receive('v1\n\nagent')
  expect(it.text).toBe('v1 typed\n\nagent')
  await vi.advanceTimersByTimeAsync(AUTOSAVE_MS)
  expect(it.sent).toEqual(['v1 typed\n\nagent'])
  await answer(true)
  expect(it.state).toBe('saved')
})

test('one that arrives while a save is on its way joins after it', async () => {
  const { it, sync, answer, type } = start('v1')
  type('v1 typed')
  void sync.save()
  // The store shows our text at once, then someone else's added to it.
  sync.receive('v1 typed')
  sync.receive('v1 typed\n\nagent')
  await answer(true)
  expect(it.text).toBe('v1 typed\n\nagent')
  expect(it.sent).toHaveLength(1)
})

test.each([
  ['mine', 'mine', ['mine']],
  ['theirs', 'theirs', []],
] as const)('the same line changed by both waits for a choice: %s', (choice, text, sent) => {
  const { it, sync, type } = start('v1')
  type('mine')
  sync.receive('theirs')
  expect(it).toMatchObject({ text: 'mine', state: 'conflict' })
  void sync.save()
  expect(it.sent).toEqual([])
  expect(sync.atRisk()).toBe(true)
  sync.settle(choice)
  expect(it.text).toBe(text)
  expect(it.sent).toEqual(sent)
})

test('a save refused because the text had changed joins that change and goes again at once (TCK-299)', async () => {
  const { it, sync, answer, type } = start('v1')
  type('v1 typed')
  void sync.save()
  await answer({ current: 'v1\n\nagent' })
  expect(it).toMatchObject({ text: 'v1 typed\n\nagent', sent: ['v1 typed', 'v1 typed\n\nagent'], bases: ['v1', 'v1\n\nagent'] })
  await answer(true)
  expect(it.state).toBe('saved')
})

test('one refused over the same line asks, and after the page went away it asks on coming back (TCK-299)', async () => {
  const first = start('v1', 'issue-1')
  first.type('mine')
  void first.sync.save()
  await first.answer({ current: 'theirs' })
  expect(first.it).toMatchObject({ text: 'mine', state: 'conflict', sent: ['mine'] })
  first.sync.settle('mine')
  expect(first.it.bases).toEqual(['v1', 'theirs'])
  first.sync.close()
  await first.answer({ current: 'theirs again' })

  const second = start('theirs again', 'issue-1')
  second.sync.restore()
  expect(second.it).toMatchObject({ text: 'mine', state: 'conflict', sent: [] })
})

test('a failed save keeps the text, through the store putting the old one back, until one works (TCK-232)', async () => {
  const { it, sync, answer, type } = start('v1')
  type('v1 typed')
  void sync.save()
  sync.receive('v1 typed')
  sync.receive('v1')
  await answer(false)
  sync.receive('v1')
  expect(it).toMatchObject({ text: 'v1 typed', state: 'failed' })
  void sync.save()
  await answer(true)
  expect(it).toMatchObject({ sent: ['v1 typed', 'v1 typed'], state: 'saved' })
})

test('typing during a save is saved after it', async () => {
  const { it, sync, answer, type } = start('v1')
  type('v1 a')
  void sync.save()
  type('v1 ab')
  void sync.save()
  await answer(true)
  expect(it.sent).toEqual(['v1 a', 'v1 ab'])
})

test('a closing page sends the text at once, and a reload finds it when that failed (TCK-275)', async () => {
  const first = start('v1', 'issue-1')
  first.type('v1 typed')
  first.sync.leave()
  expect(first.it.sent).toEqual(['v1 typed'])

  const second = start('v1\n\nagent', 'issue-1')
  second.sync.restore()
  expect(second.it.text).toBe('v1 typed\n\nagent')
  await second.answer(true)
  expect(sessionStorage).toHaveLength(0)
})

test('leaving the page offline keeps the text for coming back, though the store still shows it as saved', async () => {
  const first = start('v1', 'issue-1')
  first.type('v1 typed')
  first.sync.close()
  await first.answer(false)

  const second = start('v1 typed', 'issue-1')
  second.sync.restore()
  second.sync.receive('v1')
  await second.answer(false)
  expect(second.it).toMatchObject({ text: 'v1 typed', state: 'failed' })
})

test('a later save of an open editor drops an older draft', async () => {
  const { sync, answer, type } = start('v1', 'issue-1')
  type('v1 a')
  sync.leave()
  type('v1 b')
  await answer(true)
  await vi.advanceTimersByTimeAsync(AUTOSAVE_MS)
  await answer(true)
  expect(sessionStorage).toHaveLength(0)
})

test('an image that finishes after its page went away goes into the newest text (TCK-274)', async () => {
  const first = start('v1', 'issue-1')
  first.type('v1 typed')
  first.sync.close()
  await first.answer(true)

  const second = start('v1 typed', 'issue-1')
  second.type('v1 typed\n\nmore')
  void second.sync.save()
  await second.answer(true)

  first.it.text = 'v1 typed ![x](/api/uploads/1)'
  first.sync.late()
  expect(first.it.sent.at(-1)).toBe('v1 typed ![x](/api/uploads/1)\n\nmore')
})
