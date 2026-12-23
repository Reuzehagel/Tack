import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'

const script = /<script>([^]*?)<\/script>/.exec(readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8'))![1]!

// One load of the page whose own script is missing: what it shows, and how long until it loads again.
function failedLoad(storage: Map<string, string> | undefined, { file = 'script', readyState = 'interactive' } = {}) {
  let fail: (event: object) => void = () => {}
  let wait: number | undefined
  const shown: string[] = []
  const element = () => ({ setAttribute() {}, style: {}, append: (child: unknown) => typeof child === 'string' && shown.push(child) })
  const page = { addEventListener: (_: string, listen: typeof fail) => (fail = listen) }
  const kept = {
    getItem: (key: string) => (storage ? (storage.get(key) ?? null) : new Error('blocked')),
    setItem: (key: string, value: string) => {
      if (!storage) throw new Error('blocked')
      storage.set(key, value)
    },
  }
  const document = { readyState, createElement: element, documentElement: { setAttribute() {}, getAttribute: () => 'system', append() {} } }
  // oxlint-disable-next-line no-implied-eval, no-new-func -- runs index.html's own inline script, which can't be imported.
  new Function('window', 'document', 'sessionStorage', 'localStorage', 'setTimeout', script)(page, document, kept, kept, (_: unknown, ms: number) => {
    wait = ms
  })
  const target = { matches: () => file === 'script' }
  fail({ target })
  fail({ target })
  return { wait, shown: shown.join() }
}

test('a page whose script is missing loads again, at once and then with waits, and stops after about two minutes', () => {
  vi.useFakeTimers()
  const storage = new Map<string, string>()
  expect(failedLoad(storage)).toEqual({ wait: 0, shown: '' })
  let waited = 0
  for (;;) {
    const { wait, shown } = failedLoad(storage)
    if (wait === undefined) {
      expect(shown).toContain('Check your connection')
      break
    }
    expect(shown).toBe('Loading the latest version of Tack…')
    waited += wait
    vi.advanceTimersByTime(wait)
  }
  expect(waited).toBeGreaterThan(60_000)
  expect(waited).toBeLessThan(150_000)

  // A later deploy starts over.
  vi.advanceTimersByTime(61_000)
  expect(failedLoad(storage).wait).toBe(0)
  vi.useRealTimers()
})

test('a page that can’t count its tries never reloads by itself', () => {
  expect(failedLoad(undefined).wait).toBeUndefined()
})

test('a missing picture, or code fetched ahead once the page is up, loads nothing again', () => {
  expect(failedLoad(new Map(), { file: 'img' }).wait).toBeUndefined()
  expect(failedLoad(new Map(), { readyState: 'complete' }).wait).toBeUndefined()
})
