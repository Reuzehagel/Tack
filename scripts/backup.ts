// Export a Tack to one file, or import that file into an empty Tack, through its API (worker/routes/backup.ts):
//   pnpm backup export [file]    writes tack-<day>.json, or the file given
//   pnpm backup import <file>
// On this checkout's dev server by default, where DEV_AUTO_SIGN_IN needs no token. --url <address> for another Tack,
// on Cloudflare or self-hosted, with TACK_TOKEN set to a token from `pnpm add-agent [--remote | --self-hosted]`.
import { readFileSync, writeFileSync } from 'node:fs'
import { devUrl } from './dev-port.ts'

const args = process.argv.slice(2)
const at = args.indexOf('--url')
const base = (at === -1 ? devUrl() : args.splice(at, 2)[1]!).replace(/\/$/, '')
const [command, file] = args
if ((command !== 'export' && command !== 'import') || (command === 'import' && !file)) {
  console.error('usage: pnpm backup export [file] | import <file>  [--url <address>]   (TACK_TOKEN for a token)')
  process.exit(2)
}

const headers: Record<string, string> = { 'content-type': 'application/json' }
if (process.env.TACK_TOKEN) headers.authorization = `Bearer ${process.env.TACK_TOKEN}`

const response = await fetch(`${base}/api/${command}`, {
  method: command === 'export' ? 'GET' : 'POST',
  headers,
  body: command === 'import' ? readFileSync(file!, 'utf8') : undefined,
})
const text = await response.text()
if (!response.ok) {
  console.error(`${response.status}: ${(JSON.parse(text || '{}') as { error?: string }).error ?? text}`)
  process.exit(1)
}
if (command === 'export') {
  const out = file ?? `tack-${new Date().toISOString().slice(0, 10)}.json`
  writeFileSync(out, text)
  console.log(`Exported ${base} to ${out}`)
} else {
  const { imported } = JSON.parse(text) as { imported: Record<string, number> }
  console.log(
    `Imported into ${base}: ${Object.entries(imported)
      .map(([what, count]) => `${count} ${what}`)
      .join(', ')}`,
  )
}
