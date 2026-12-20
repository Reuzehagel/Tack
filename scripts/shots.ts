// Sharp screenshots (2× pixels) with headless Edge or Chrome over the DevTools protocol, for a review's comment: the
// Browser pane's screenshots are low resolution. A dev server on localhost signs you in as Ada, so no login.
//
//   import { open } from 'file:///<repo>/scripts/shots.ts'   (a file:// URL, so it works on Windows)
//   const page = await open({ width: 1280, theme: 'dark' })
//   await page.goto('http://localhost:5174/issues/tck-1')
//   await page.click({ text: 'Ada Lovelace', within: 'main aside' })
//   await page.shot('shots/01-assignee-picker-1280-dark.png')
//   await page.close()
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { devUrl } from './dev-port.ts'

const browsers = [
  process.env.SHOTS_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/microsoft-edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]

// A CSS selector, or a control (button, link, menu item…) by its text or, for an icon-only one, its aria-label or
// title: exact first, else containing it, optionally inside the `within` selector. When several elements match
// equally it refuses unless `nth` (0 first) says which; the one it uses is printed.
export type Target = string | { text: string; within?: string; nth?: number }

type Match = { tag: string; text: string; x: number; y: number; width: number; height: number }

// One line for a matched element, e.g. `<button> "High" 64×24 at 120,300`.
export function describe({ tag, text, x, y, width, height }: Match) {
  const label = text.replace(/\s+/g, ' ').trim()
  return `<${tag}> "${label.length > 40 ? `${label.slice(0, 40)}…` : label}" ${Math.round(width)}×${Math.round(height)} at ${Math.round(x)},${Math.round(y)}`
}

type Options = { width?: number; height?: number; theme?: 'light' | 'dark'; scale?: number }
type Message = { id?: number; result?: unknown; error?: { message: string } }

export async function open({ width = 1280, height = width < 768 ? 844 : 900, theme = 'light', scale = 2 }: Options = {}) {
  const executable = browsers.find((path) => path && existsSync(path))
  if (!executable) throw new Error('No Edge or Chrome found: set SHOTS_BROWSER to one')
  const profile = mkdtempSync(join(tmpdir(), 'shots-'))
  const browser = spawn(
    executable,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'],
    {
      stdio: 'ignore',
    },
  )
  const portFile = join(profile, 'DevToolsActivePort')
  for (let tries = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); tries++) {
    if (tries > 100) throw new Error(`${executable} did not start`)
    await sleep(100)
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[]
  const socket = new WebSocket(targets.find((target) => target.type === 'page')!.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })

  let lastId = 0
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data)) as Message
    const waiter = message.id === undefined ? undefined : pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id!)
    if (message.error) waiter.reject(new Error(message.error.message))
    else waiter.resolve(message.result)
  }
  const send = <T = unknown>(method: string, params: object = {}) =>
    new Promise<T>((resolve, reject) => {
      const id = ++lastId
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async <T = unknown>(expression: string) => {
    const { result, exceptionDetails } = await send<{
      result: { value: T }
      exceptionDetails?: { text: string; exception?: { description?: string } }
    }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const waitFor = async (expression: string, timeout = 10_000) => {
    for (const started = Date.now(); !(await evaluate<boolean>(`!!(${expression})`)); await sleep(100)) {
      if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${expression}`)
    }
  }

  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 768 })
  await send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  })
  if (width < 768) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  // The elements a text target matches (the exact-text ones, else those containing it), as a page expression.
  const candidates = (target: { text: string; within?: string }) => {
    const root = target.within ? `document.querySelector(${JSON.stringify(target.within)})` : 'document.body'
    const controls =
      'button,a,input,textarea,label,summary,[role=button],[role=combobox],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=tab],[role=checkbox],[role=switch],[contenteditable=true]'
    return `(() => { const root = ${root}; if (!root) return [];
      const all = [...root.querySelectorAll('*')].filter((e) => e.getClientRects().length), text = ${JSON.stringify(target.text)};
      const names = (e) => [e.textContent.trim(), e.getAttribute('aria-label'), e.getAttribute('title')].filter(Boolean);
      const pick = (l) => [...new Set(l.filter((e) => !l.some((o) => o !== e && e.contains(o))).map((e) => e.closest(${JSON.stringify(controls)}) ?? e))];
      const exact = pick(all.filter((e) => names(e).includes(text)));
      return exact.length ? exact : pick(all.filter((e) => names(e).some((n) => n.includes(text)))) })()`
  }
  const find = (target: Target) =>
    typeof target === 'string' ? `document.querySelector(${JSON.stringify(target)})` : `${candidates(target)}[${target.nth ?? 0}]`
  const center = async (target: Target) => {
    await waitFor(find(target))
    if (typeof target === 'string') {
      return evaluate<{ x: number; y: number }>(
        `(() => { const e = ${find(target)}; e.scrollIntoViewIfNeeded(); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
      )
    }
    const { used, count, others } = await evaluate<{ used: Match; count: number; others: Match[] }>(
      `(() => { const list = ${candidates(target)}, e = list[${target.nth ?? 0}]; e.scrollIntoViewIfNeeded();
        const box = (e) => { const r = e.getBoundingClientRect(); return { tag: e.tagName.toLowerCase(), text: e.getAttribute('aria-label') ?? e.textContent, x: r.x, y: r.y, width: r.width, height: r.height } };
        return { used: box(e), count: list.length, others: list.slice(0, 5).map(box) } })()`,
    )
    if (target.nth === undefined && count > 1) {
      throw new Error(
        `${JSON.stringify(target.text)} matches ${count} elements: ${others.map(describe).join('; ')}. Set nth, or narrow it with within.`,
      )
    }
    console.log(`matched ${JSON.stringify(target.text)}: ${describe(used)}`)
    return { x: used.x + used.width / 2, y: used.y + used.height / 2 }
  }
  const mouse = (type: string, point: { x: number; y: number }, button = 'left') =>
    send('Input.dispatchMouseEvent', { type, ...point, button, clickCount: 1 })
  const keyCodes: Record<string, number> = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }

  return {
    send,
    evaluate,
    waitFor,
    sleep,
    // Loads a page and waits for it to settle: <main> has content (a dev server still optimizing deps serves a blank
    // page for a while), then data loaded, fonts in.
    async goto(url: string, settle = 1200, timeout = 60_000) {
      await send('Page.navigate', { url })
      await waitFor(`document.readyState === 'complete'`)
      try {
        await waitFor(`document.querySelector('main')?.textContent.trim()`, timeout)
      } catch {
        throw new Error(`${url} still had no <main> content after ${timeout / 1000} s: the dev server may still be starting, or the page is blank`)
      }
      await sleep(settle)
    },
    async click(target: Target, settle = 400) {
      const point = await center(target)
      await mouse('mouseMoved', point, 'none')
      await mouse('mousePressed', point)
      await mouse('mouseReleased', point)
      await sleep(settle)
    },
    // The settle outlasts a tooltip's 600 ms open delay.
    async hover(target: Target, settle = 1000) {
      await mouse('mouseMoved', await center(target), 'none')
      await sleep(settle)
    },
    // The pointer to the page's top-left corner, so what it last clicked loses its hover look.
    async unhover(settle = 200) {
      await mouse('mouseMoved', { x: 0, y: 0 }, 'none')
      await sleep(settle)
    },
    async type(text: string, settle = 300) {
      await send('Input.insertText', { text })
      await sleep(settle)
    },
    // A key by its DOM name: 'Enter', 'Escape', 'ArrowRight', 'c'…
    async key(key: string, settle = 300) {
      const single = key.length === 1
      const code = single ? `Key${key.toUpperCase()}` : key
      const windowsVirtualKeyCode = keyCodes[key] ?? key.toUpperCase().charCodeAt(0)
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode })
      if (single) await send('Input.dispatchKeyEvent', { type: 'char', key, text: key })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode })
      await sleep(settle)
    },
    // A PNG of the viewport, of the whole document with fullPage, or of the first element matching the CSS selector
    // clip with 8px around it, grown to take in any open popup (a menu, tooltip or hover card portaled elsewhere). The
    // page scrolls only when the clip isn't already in view, so what the pointer hovers keeps its hover.
    async shot(path: string, { fullPage = false, clip }: { fullPage?: boolean; clip?: string } = {}) {
      const box = clip
        ? await evaluate<{ x: number; y: number; width: number; height: number; beyond: boolean } | string>(`(async () => {
            // A popup still opening measures smaller than it ends.
            const finite = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
            await Promise.all(finite.map((a) => a.finished.catch(() => {})))
            const element = document.querySelector(${JSON.stringify(clip)})
            if (!element) return 'matched nothing'
            element.scrollIntoViewIfNeeded()
            const r = element.getBoundingClientRect()
            if (!r.width || !r.height) return 'is hidden at this width'
            const popups = [...document.querySelectorAll(':popover-open')].map((p) => p.getBoundingClientRect()).filter((p) => p.width && p.height)
            const edge = (side, pick) => pick(r[side], ...popups.map((p) => p[side]))
            const x = Math.max(0, edge('left', Math.min) + scrollX - 8), y = Math.max(0, edge('top', Math.min) + scrollY - 8)
            const width = edge('right', Math.max) + scrollX + 8 - x, height = edge('bottom', Math.max) + scrollY + 8 - y
            const beyond = x < scrollX || y < scrollY || x + width > scrollX + innerWidth || y + height > scrollY + innerHeight
            return { x, y, width, height, beyond }
          })()`)
        : undefined
      if (typeof box === 'string') throw new Error(`--clip ${clip} ${box}`)
      // Capturing beyond the viewport resizes it for the shot, which moves or fades an open popup: only when needed.
      const area = box
        ? { clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }, captureBeyondViewport: box.beyond }
        : { captureBeyondViewport: fullPage }
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'png', ...area })
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, Buffer.from(data, 'base64'))
      return path
    },
    // On Windows msedge.exe starts the real browser and exits at once, so kill() can't stop it: ask the browser to
    // close, which ends its child processes too, and it drops this socket as it goes.
    async close() {
      const closed = new Promise((resolve) => socket.addEventListener('close', resolve))
      send('Browser.close').catch(() => {})
      await Promise.race([closed, sleep(5000)])
      socket.close()
      browser.kill()
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
      } catch (error) {
        console.warn(`Could not remove ${profile}: ${(error as Error).message}`)
      }
    },
  }
}

// The route in a command-line path. Git Bash turns /issues/tck-1 into C:/Program Files/Git/issues/tck-1 before node
// sees it: undo that, and accept a path without its leading slash.
export function routeOf(arg: string) {
  const route = arg.replace(/^[a-z]:[\\/](?:.*?[\\/])?Git[\\/]/i, '').replaceAll('\\', '/')
  if (/^[a-z]:/i.test(route)) throw new Error(`${arg} is a file path, not a route like /issues/tck-1`)
  return route.startsWith('/') ? route : `/${route}`
}

// pnpm shots <path> [--click <text>]… [--hover <text>] [--clip <selector>] [--port <n>]: the page at 390 and 1280 wide,
// light and dark, on this checkout's dev server, clicking each control by its text (or aria-label) in order, then
// pointing at the --hover one, before each shot; with --clip, only the first element matching that CSS selector and
// any popup open.
if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      click: { type: 'string', multiple: true, default: [] },
      hover: { type: 'string' },
      clip: { type: 'string' },
      port: { type: 'string' },
    },
  })
  const [arg] = positionals
  if (!arg || positionals.length > 1) throw new Error('Usage: pnpm shots <path> [--click <text>]… [--hover <text>] [--clip <selector>] [--port <n>]')
  const path = routeOf(arg)
  const base = values.port ? `http://localhost:${values.port}` : devUrl()
  const words = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  // A selector names the clip by its first 24 characters' words, enough to tell two clips apart.
  const slug = [
    words([path, ...values.click, ...(values.hover ? ['hover', values.hover] : [])].join('-')) || 'home',
    ...(values.clip ? [`clip-${words(values.clip).slice(0, 24).replace(/-$/, '')}`] : []),
  ].join('-')
  for (const width of [390, 1280]) {
    for (const theme of ['light', 'dark'] as const) {
      const page = await open({ width, theme })
      try {
        await page.goto(base + path)
        if ((await page.evaluate<string>('location.pathname')) === '/login') {
          throw new Error(`${base} showed its login page: run pnpm dev-login, then restart the dev server`)
        }
        // nth 0: the command line has no way to say which, so it keeps the first match (printed) instead of refusing.
        for (const text of values.click) await page.click({ text, nth: 0 })
        if (values.hover) await page.hover({ text: values.hover, nth: 0 })
        else if (values.click.length) await page.unhover()
        console.log(await page.shot(`shots/${slug}-${width}-${theme}.png`, { clip: values.clip }))
      } finally {
        await page.close()
      }
    }
  }
}
