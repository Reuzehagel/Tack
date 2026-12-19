// pnpm align <path> <row selector> [--click <text>]… [--port <n>]: for each matching row on this checkout's dev server,
// at 390 and 1280 wide, its first icon's center and first text's left edge, flagging the rows that differ from most.
//   pnpm align /issues "main a[href^='/issues/']"
import { parseArgs } from 'node:util'
import { devUrl } from './dev-port.ts'
import { open, routeOf } from './shots.ts'

export type Row = { name: string; iconX: number; iconY: number; textX: number; dy: number }
const fields = ['iconX', 'textX', 'dy'] as const

// The rows whose icon center, text left edge or icon-to-text vertical offset is more than half a pixel off the most
// common value (the "odd ones out"), with that common value.
export function oddOnes(rows: Row[]) {
  const common = Object.fromEntries(
    fields.map((field) => {
      const counts = new Map<number, number>()
      for (const row of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1)
      return [field, [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0]
    }),
  ) as Record<(typeof fields)[number], number>
  return { common, odd: rows.filter((row) => fields.some((field) => Math.abs(row[field] - common[field]) > 0.5)) }
}

// Per visible row: its first visible svg or img, and the first non-blank text node with a box that isn't screen-reader
// only.
const measure = (selector: string) => `(() => [...document.querySelectorAll(${JSON.stringify(selector)})]
  .filter((row) => row.getClientRects().length)
  .map((row) => {
    const icon = [...row.querySelectorAll('svg,img')].find((e) => e.getClientRects().length)?.getBoundingClientRect()
    const words = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    let text
    for (let node; !text && (node = words.nextNode()); ) {
      if (!node.data.trim()) continue
      // Screen-reader text (sr-only: a 1px clipped box) isn't where a row's text starts on screen.
      const host = node.parentElement.getBoundingClientRect()
      if (host.width <= 1 && host.height <= 1) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      if (box.width) text = box
    }
    if (!icon || !text) return null
    const round = (n) => Math.round(n * 10) / 10
    return { name: row.textContent.trim().slice(0, 30), iconX: round(icon.x + icon.width / 2), iconY: round(icon.y + icon.height / 2),
      textX: round(text.x), dy: round(icon.y + icon.height / 2 - (text.y + text.height / 2)) }
  }))()`

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { click: { type: 'string', multiple: true, default: [] }, port: { type: 'string' } },
  })
  const [arg, selector] = positionals
  if (!arg || !selector || positionals.length > 2) {
    throw new Error('Usage: pnpm align <path> <row selector> [--click <text>]… [--port <n>]')
  }
  const base = values.port ? `http://localhost:${values.port}` : devUrl()
  let oddRows = 0
  for (const width of [390, 1280]) {
    const page = await open({ width, scale: 1 })
    try {
      await page.goto(base + routeOf(arg))
      if ((await page.evaluate<string>('location.pathname')) === '/login') {
        throw new Error(`${base} showed its login page: run pnpm dev-login, then restart the dev server`)
      }
      for (const text of values.click) await page.click({ text })
      const rows = (await page.evaluate<(Row | null)[]>(measure(selector))).filter((row) => row !== null)
      if (!rows.length) throw new Error(`${width}: no visible row matching ${selector} has both an icon and text`)
      const { common, odd } = oddOnes(rows)
      console.log(
        `${width}: ${rows.length} rows, icon center x ${common.iconX}, text left ${common.textX}, icon-text dy ${common.dy}; ${odd.length} odd`,
      )
      for (const row of odd) console.log(`  ${row.name}: icon x ${row.iconX}, text left ${row.textX}, dy ${row.dy}`)
      oddRows += odd.length
    } finally {
      await page.close()
    }
  }
  process.exitCode = oddRows ? 1 : 0
}
