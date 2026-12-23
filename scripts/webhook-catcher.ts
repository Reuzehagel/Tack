// pnpm webhook-catcher [port] [secret]: receives agent webhook deliveries (docs/data/agents.md, Agent webhooks) and prints
// each one's headers and body and whether its signature holds. It prints the URL to set in Settings → Agents, an
// agent's menu → Add webhook…; the port is 8788 unless given. The secret is the one given, else the one the local
// database holds for that URL, read on every delivery, so removing and adding the webhook (a new secret) needs no restart.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { querySql } from './d1.ts'

type Headers = Record<string, string | string[] | undefined>

// What a receiver checks: the HMAC over "<timestamp>.<body>", and a timestamp no more than five minutes off.
export function verdict(secret: string | undefined, headers: Headers, body: string, now = Date.now()) {
  if (!secret) return 'not checked: no secret given, and the local database has no webhook with this URL'
  const timestamp = String(headers['tack-timestamp'])
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`)
  const given = Buffer.from(String(headers['tack-signature']))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'signature WRONG for this secret'
  const age = Math.round(Math.abs(now / 1000 - Number(timestamp)))
  return age > 300 ? `signature ok, but the timestamp is ${age} s off: a receiver would reject it as a replay` : 'signature ok'
}

if (import.meta.main) {
  const [portArg = '8788', given] = process.argv.slice(2)
  const port = Number(portArg)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Usage: pnpm webhook-catcher [port] [secret]')
    process.exit(1)
  }
  const localSecret = () => {
    try {
      return querySql('SELECT webhook_secret FROM users WHERE webhook_url LIKE ?', [`http://localhost:${port}/%`])[0]?.rows[0]?.[0] as
        | string
        | undefined
    } catch {
      return undefined
    }
  }
  createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      // Answered first: Tack gives a receiver 5 seconds, and reading the secret starts the cf CLI.
      res.writeHead(204).end()
      console.log(`\n${new Date().toLocaleTimeString()} ${req.method} ${req.url}`)
      for (const [name, value] of Object.entries(req.headers)) console.log(`  ${name}: ${String(value)}`)
      try {
        console.log(JSON.stringify(JSON.parse(body), null, 2))
      } catch {
        console.log(body)
      }
      console.log(verdict(given ?? localSecret(), req.headers, body))
    })
  })
    .on('error', (error) => {
      console.error((error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Port ${port} is taken: pnpm webhook-catcher <another port>` : error)
      process.exit(1)
    })
    .listen(port, () => console.log(`Catching webhooks. In Settings → Agents, an agent's menu → Add webhook…, set:\n  http://localhost:${port}/hook`))
}
