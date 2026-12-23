import { expect, test, vi } from 'vitest'
import { scriptOf, showsLogin } from './live-page.ts'

const url = 'https://tack.test/login'
const blank = { shown: false, scripts: ['https://tack.test/assets/index-new.js'], text: '' }
const shown = { ...blank, shown: true, text: 'Sign in to Tack' }
const previous = { ...shown, scripts: ['https://tack.test/assets/index-old.js'] }

// A browser whose page looks like each of these in turn, then like the last for good; an Error is a page mid-load.
function browserOf(...looks: (typeof blank | Error)[]) {
  const page = {
    send: vi.fn(async () => undefined),
    evaluate: vi.fn(async () => {
      const next = looks.length > 1 ? looks.shift()! : looks[0]!
      if (next instanceof Error) throw next
      return next
    }),
    close: vi.fn(async () => {}),
  }
  const options = { browser: async () => page as never, script: '/assets/index-new.js', poll: 1, stuck: 1000, timeout: 60 }
  return { page, options }
}

test('a page that loads itself again until it shows passes, without being loaded over', async () => {
  const { page, options } = browserOf(blank, new Error('Inspected target navigated'), blank, shown)
  expect(await showsLogin(url, { ...options, timeout: 5000 })).toEqual({ result: 'shown', detail: 'Sign in to Tack' })
  expect(page.send).toHaveBeenCalledTimes(1)
  expect(page.close).toHaveBeenCalled()
})

test('a page that stays blank fails with what it showed', async () => {
  const { page, options } = browserOf({ ...blank, text: 'Loading the latest version of Tack…' })
  expect(await showsLogin(url, options)).toEqual({ result: 'blank', detail: 'Loading the latest version of Tack…' })
  expect(page.close).toHaveBeenCalled()
})

test('a stuck page is opened afresh', async () => {
  const { page, options } = browserOf(blank)
  await showsLogin(url, { ...options, stuck: 5 })
  expect(page.send.mock.calls.length).toBeGreaterThan(1)
})

test('the previous version showing is not the new one showing', async () => {
  const { page, options } = browserOf(previous, previous, shown)
  expect((await showsLogin(url, { ...options, timeout: 5000 })).result).toBe('shown')
  expect(page.send).toHaveBeenCalledTimes(3)
  expect((await showsLogin(url, browserOf(previous).options)).result).toBe('previous version')
  expect((await showsLogin(url, { ...browserOf(previous).options, script: undefined })).result).toBe('shown')
})

test('no browser to open skips the check, saying why', async () => {
  const browser = () => Promise.reject(new Error('No Edge or Chrome found'))
  expect(await showsLogin(url, { browser })).toEqual({ result: 'no browser', detail: 'No Edge or Chrome found' })
})

test('the script a build loads is found past the inline one', () => {
  const html = '<script>\n  var a = 1\n</script><script type="module" crossorigin src="/assets/index-C5.js"></script>'
  expect(scriptOf(html)).toBe('/assets/index-C5.js')
})
