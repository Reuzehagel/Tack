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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { devUrl, routeOf } from './dev-port.ts'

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

export const findBrowser = () => browsers.find((path) => path && existsSync(path))

// A CSS selector, or a control (button, link, menu item…) by its text or, for an icon-only one, its aria-label or
// title: exact first, else containing it, optionally inside the `within` selector. When several elements match
// equally it refuses unless `nth` (0 first) says which; the one it uses is printed.
export type Target = string | { text: string; within?: string; nth?: number }

// A control that never appeared on the page: a typo, or one this width hides.
export class MissingControl extends Error {}

type Match = { tag: string; text: string; x: number; y: number; width: number; height: number }

// One line for a matched element, e.g. `<button> "High" 64×24 at 120,300`.
export function describe({ tag, text, x, y, width, height }: Match) {
  const label = text.replace(/\s+/g, ' ').trim()
  return `<${tag}> "${label.length > 40 ? `${label.slice(0, 40)}…` : label}" ${Math.round(width)}×${Math.round(height)} at ${Math.round(x)},${Math.round(y)}`
}

const modifiers: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
// Windows' key codes, for the keys whose code isn't their character's.
const named: Record<string, number> = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  Space: 32,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
}
const marks: Record<string, [string, number]> = {
  ',': ['Comma', 188],
  '.': ['Period', 190],
  '/': ['Slash', 191],
  '?': ['Slash', 191],
  '[': ['BracketLeft', 219],
  ']': ['BracketRight', 221],
}

// What the browser is sent for a key by its DOM name, with any modifiers before it: 'Enter', 'c', 'Control+k'. `text` is
// what it types, if anything: Enter without its line break presses no button and sends no form.
export function keyPress(combo: string) {
  const parts = combo.split(/\+(?=.)/)
  const name = parts.pop()!
  const held = parts.map((part) => modifiers[part])
  const single = name.length === 1
  if (held.includes(undefined) || (!single && !named[name])) {
    throw new Error(
      `No key ${JSON.stringify(combo)}: a character or ${Object.keys(named).join(', ')}, after any of ${Object.keys(modifiers).join('+, ')}+`,
    )
  }
  const mask = held.reduce<number>((sum, bit) => sum + bit!, 0)
  const key = name === 'Space' ? ' ' : single && mask & 8 ? name.toUpperCase() : name
  const letter = /^[a-z]$/i.test(name)
  const [code, windowsVirtualKeyCode] = marks[name] ?? [
    letter ? `Key${name.toUpperCase()}` : /^\d$/.test(name) ? `Digit${name}` : single ? '' : name,
    named[name] ?? (letter || /^\d$/.test(name) ? name.toUpperCase().charCodeAt(0) : 0),
  ]
  const types = !(mask & 7) && (single || name === 'Space' || name === 'Enter')
  return { key, code, windowsVirtualKeyCode, modifiers: mask, text: types ? (name === 'Enter' ? '\r' : key) : undefined }
}

// Browser profiles that runs before today couldn't remove, a few at a time.
function removeOldProfiles() {
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000
  const old = readdirSync(tmpdir())
    .filter((name) => /^shots-\w{6}$/.test(name))
    .map((name) => join(tmpdir(), name))
    .filter((path) => ['Default', 'Local State'].some((file) => existsSync(join(path, file))) && statSync(path).mtimeMs < dayAgo)
  for (const path of old.slice(0, 10)) {
    try {
      rmSync(path, { recursive: true, force: true })
    } catch {
      // Another run's turn.
    }
  }
}

type Options = { width?: number; height?: number; theme?: 'light' | 'dark'; scale?: number }
type Message = { id?: number; result?: unknown; error?: { message: string } }

export async function open({ width = 1280, height = width < 768 ? 844 : 900, theme = 'light', scale = 2 }: Options = {}) {
  const executable = findBrowser()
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
  const waitFor = async (expression: string, timeout = 10_000, error = new Error(`Timed out waiting for ${expression}`)) => {
    for (const started = Date.now(); !(await evaluate<boolean>(`!!(${expression})`)); await sleep(100)) {
      if (Date.now() - started > timeout) throw error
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
    const name = typeof target === 'string' ? target : JSON.stringify(target.text) + (target.within ? ` in ${target.within}` : '')
    await waitFor(find(target), 10_000, new MissingControl(`no ${name} on the page after 10 s`))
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
  // On a touch screen (a width under 768 here), ui-sdk takes a mouse press without force for a screen reader's tap, and its
  // pickers then focus an option, not their search.
  const mouse = (type: string, point: { x: number; y: number }, button = 'left') =>
    send('Input.dispatchMouseEvent', { type, ...point, button, clickCount: 1, force: type === 'mousePressed' ? 0.5 : 0 })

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
    // A key by its DOM name, with any modifiers: 'Enter', 'ArrowRight', 'c', 'Control+k', 'Shift+Tab'…
    async key(combo: string, settle = 300) {
      const { text, ...press } = keyPress(combo)
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...press })
      if (text) await send('Input.dispatchKeyEvent', { type: 'char', ...press, text })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...press })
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
      // The browser's processes hold their files a while after it closes, longer on a busy computer.
      for (const started = Date.now(); ; await sleep(250)) {
        try {
          rmSync(profile, { recursive: true, force: true })
          break
        } catch (error) {
          if (Date.now() - started < 15_000) continue
          console.warn(`Could not remove ${profile}, so a run after today will: ${(error as Error).message}`)
          break
        }
      }
      removeOldProfiles()
    },
  }
}

const baseOf = (port?: string) => (port ? `http://localhost:${port}` : devUrl())

// Goes to a command-line path on this checkout's dev server, or the one on `port`, which signs in by itself.
export async function visit(page: Awaited<ReturnType<typeof open>>, path: string, port?: string) {
  const base = baseOf(port)
  await page.goto(base + routeOf(path))
  if ((await page.evaluate<string>('location.pathname')) === '/login') {
    throw new Error(`${base} showed its login page: run pnpm dev-login, then restart the dev server`)
  }
}

// Shoots 390 and 1280 wide, light and dark. A width that hides a control is skipped with a line saying so; a control
// missing at both, or in one theme only, is an error.
export async function shootAll(shoot: (width: number, theme: 'light' | 'dark') => Promise<void>) {
  let missing: MissingControl | undefined
  let shots = 0
  for (const width of [390, 1280]) {
    try {
      await shoot(width, 'light')
    } catch (error) {
      if (!(error instanceof MissingControl)) throw error
      console.log(`Skipped ${width} wide: ${error.message}`)
      missing = error
      continue
    }
    await shoot(width, 'dark')
    shots += 2
  }
  if (!shots && missing) throw missing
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
  // Under Git Bash, pnpm's own line above this one shows the rewritten path, C:/Program Files/Git/issues.
  console.log(`Shooting ${baseOf(values.port)}${path}`)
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
  try {
    await shootAll(async (width, theme) => {
      const page = await open({ width, theme })
      try {
        await visit(page, path, values.port)
        // nth 0: the command line has no way to say which, so it keeps the first match (printed) instead of refusing.
        for (const text of values.click) await page.click({ text, nth: 0 })
        if (values.hover) await page.hover({ text: values.hover, nth: 0 })
        else if (values.click.length) await page.unhover()
        console.log(await page.shot(`shots/${slug}-${width}-${theme}.png`, { clip: values.clip }))
      } finally {
        await page.close()
      }
    })
  } catch (error) {
    if (!(error instanceof MissingControl)) throw error
    console.error(`Failed: ${error.message}`)
    process.exitCode = 1
  }
}
