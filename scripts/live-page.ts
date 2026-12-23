// The step of `pnpm run deploy` after the health check, which answers while a fresh page can still be blank: opens the
// login page in headless Edge or Chrome until it shows, and exits 1 when it hasn't within two minutes. Read-only.
//   node scripts/live-page.ts <address> [--this-build]   --this-build waits for the version this checkout last built
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { open } from './shots.ts'

type Page = Pick<Awaited<ReturnType<typeof open>>, 'send' | 'evaluate' | 'close'>
type Seen = { shown: boolean; scripts: string[]; text: string }
type Options = { script?: string; timeout?: number; stuck?: number; poll?: number; browser?: () => Promise<Page> }

// Shown is the form (sign in, or a fresh install's first account) with nothing over it, such as index.html's "Loading
// the latest version" note.
const look = `(() => {
  const form = document.querySelector('main form'), box = form?.getBoundingClientRect()
  const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
  return {
    shown: document.readyState === 'complete' && !!top && form.contains(top),
    scripts: [...document.scripts].map((script) => script.src),
    text: document.documentElement.innerText.trim().replace(/\\s+/g, ' ').slice(0, 80),
  }
})()`

export const scriptOf = (html: string) => /<script[^>]* src="([^"]+)"/.exec(html)?.[1]

// Right after a deploy the previous version can still answer, and its page showing says nothing about the new one: with
// `script`, only a page that loads it counts. A page that waits for its files loads itself again, so it's left alone
// for `stuck` ms before a fresh load.
export async function showsLogin(
  url: string,
  { script, timeout = 120_000, stuck = 30_000, poll = 250, browser = () => open({ scale: 1 }) }: Options = {},
): Promise<{ result: 'shown' | 'blank' | 'previous version' | 'no browser'; detail: string }> {
  let page: Page | undefined
  let problem = ''
  // A busy computer can take too long to start one.
  for (let tries = 0; !page && tries < 3; tries++) page = await browser().catch((error: Error) => void (problem = error.message))
  if (!page) return { result: 'no browser', detail: problem }
  // A browser that died never answers.
  const answer = <T>(asked: Promise<T>) => Promise.race([asked.catch(() => undefined), sleep(5000, undefined, { ref: false })])
  try {
    let last: Seen | undefined
    for (const started = Date.now(); Date.now() - started < timeout; await sleep(poll)) {
      await answer(page.send('Page.navigate', { url }))
      for (const loaded = Date.now(); Date.now() - loaded < stuck && Date.now() - started < timeout; await sleep(poll)) {
        // Between two loads there is no page to ask.
        const seen = await answer(page.evaluate<Seen>(look))
        last = seen ?? last
        if (!seen?.shown) continue
        if (!script || seen.scripts.some((src) => src.endsWith(script))) return { result: 'shown', detail: seen.text }
        break
      }
    }
    return { result: last?.shown ? 'previous version' : 'blank', detail: last?.text ?? '' }
  } finally {
    await page.close()
  }
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'this-build': { type: 'boolean' } } })
  if (positionals.length !== 1) {
    console.error('usage: node scripts/live-page.ts <address> [--this-build]')
    process.exit(2)
  }
  const url = new URL('/login', positionals[0]).href
  const built = join(import.meta.dirname, '../.cloudflare/output/v1/workers/default/assets/index.html')
  const script = values['this-build'] ? scriptOf(readFileSync(built, 'utf8')) : undefined
  console.log(`Opening ${url} until it shows`)
  const { result, detail } = await showsLogin(url, { script })
  if (result === 'shown') console.log(`It shows: ${detail}`)
  else if (result === 'no browser') console.warn(`SKIPPED: nobody checked that ${url} shows. ${detail}`)
  else if (result === 'previous version') console.error(`${url} still shows the previous version after 2 minutes`)
  else console.error(`${url} stayed blank for 2 minutes${detail && `, showing only: ${detail}`}`)
  // Not left to end by itself: a browser that didn't start in time would keep it waiting.
  process.exit(result === 'shown' || result === 'no browser' ? 0 : 1)
}
