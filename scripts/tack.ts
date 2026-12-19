// Tack's API as your agent, with the `tack` MCP server's token from ~/.claude.json (never printed):
//   pnpm tack upload a.png b.png                          uploads images, prints the Markdown that embeds each one
//   pnpm tack upload --to api/account/avatar me.png       sends an image to another upload route (here, your picture)
//   pnpm tack api PATCH api/issues/7 '{"documents":[3]}'  any route; prints the answer (the status goes to stderr)
//   pnpm tack signin-link [--to /issues/tck-3]            a one-time link (a minute) that signs a browser in as you
//                                                         for a day, for the Browser pane's navigate
//   pnpm tack check-doc 74                                fetches every uploaded image in document 74, names any
//                                                         that fail and exits 1 then
//   pnpm tack mcp get_issue '{"key":"TCK-3"}'             calls an MCP tool (every toolset) and prints its answer;
//                                                         `mcp` alone lists the tools
// On tack.utilo.dev by default; --local uses this checkout's dev server (`pnpm worktree:setup` port, else 5173), where
// DEV_AUTO_SIGN_IN needs no token. TACK_TOKEN, when set, is the token instead: signin-link --local and mcp --local need
// one, from `pnpm add-agent`. An upload nothing refers to is deleted after two days, so post its Markdown soon.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { devUrl } from './dev-port.ts'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args.splice(at, 2)[1]
}
const local = args.includes('--local') && !!args.splice(args.indexOf('--local'), 1)
const base = local ? devUrl() : 'https://tack.utilo.dev'
const command = args.shift()
if (command !== 'signin-link' && command !== 'mcp' && ((command !== 'upload' && command !== 'api' && command !== 'check-doc') || args.length === 0)) {
  console.error(
    'usage: pnpm tack [--local] upload [--to <route>] <image>... | api <METHOD> <route> [json] | signin-link [--to <path>] | check-doc <id> | mcp [<tool> [json]]',
  )
  process.exit(2)
}

function auth(): Record<string, string> {
  if (process.env.TACK_TOKEN) return { authorization: `Bearer ${process.env.TACK_TOKEN}` }
  if (local) return {}
  const configFile = join(homedir(), '.claude.json')
  type Servers = Record<string, { url?: string; headers?: Record<string, string> }> | undefined
  const config = existsSync(configFile)
    ? (JSON.parse(readFileSync(configFile, 'utf8')) as { mcpServers?: Servers; projects?: Record<string, { mcpServers?: Servers }> })
    : {}
  const servers = [config.mcpServers, ...Object.values(config.projects ?? {}).map((project) => project.mcpServers)]
  const authorization = servers.map((found) => found?.tack).find((tack) => tack?.url?.startsWith(`${base}/`))?.headers?.Authorization
  if (!authorization) throw new Error(`No tack MCP server for ${base} in ~/.claude.json`)
  return { authorization }
}

// "api/x" or "/api/x"; Git Bash rewrites a leading "/api/x" into "C:/Program Files/Git/api/x", so that is undone too.
const route = (path: string) => path.replace(/^[A-Za-z]:\/Program Files\/Git(?=\/)/, '').replace(/^\/*/, '/')

if (command === 'api') {
  const [method, path, body] = args
  const response = await fetch(base + route(path!), { method, headers: { 'content-type': 'application/json', ...auth() }, body })
  // The answer alone on stdout, so it pipes into a JSON reader; the status beside it on stderr.
  console.error(response.status)
  console.log(await response.text())
  process.exit(response.ok ? 0 : 1)
}

if (command === 'mcp') {
  const headers = auth()
  if (!headers.authorization) throw new Error('mcp --local needs TACK_TOKEN: a local agent token from `pnpm add-agent`')
  const client = new Client({ name: 'pnpm-tack', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp?toolsets=all`), { requestInit: { headers } }))
  const [tool, json] = args
  if (!tool) {
    for (const { name, description } of (await client.listTools()).tools) console.log(`${name}: ${description?.split('\n')[0] ?? ''}`)
  } else {
    const result = (await client.callTool({ name: tool, arguments: json ? JSON.parse(json) : {} })) as {
      content: { text?: string }[]
      isError?: boolean
    }
    console.log(result.content.map((part) => part.text ?? JSON.stringify(part)).join('\n'))
    process.exitCode = result.isError ? 1 : 0
  }
  await client.close()
  process.exit()
}

if (command === 'check-doc') {
  const response = await fetch(`${base}/api/documents/${args[0]}`, { headers: auth() })
  if (!response.ok) throw new Error(`document ${args[0]}: ${response.status} ${await response.text()}`)
  const { content } = (await response.json()) as { content: string }
  const urls = [...new Set(content.match(/\/api\/uploads\/[\w-]+/g))]
  const failed: string[] = []
  for (const url of urls) {
    const image = await fetch(base + url, { headers: auth() })
    if (!image.ok || !image.headers.get('content-type')?.startsWith('image/'))
      failed.push(`${url}: ${image.status} ${image.headers.get('content-type')}`)
    await image.body?.cancel()
  }
  console.log(
    failed.length === 0
      ? `${urls.length} image${urls.length === 1 ? '' : 's'}, all load`
      : `${failed.length} of ${urls.length} images fail:\n${failed.join('\n')}`,
  )
  process.exit(failed.length === 0 ? 0 : 1)
}

if (command === 'signin-link') {
  const to = flag('--to')
  const response = await fetch(`${base}/api/agent-sign-in`, { method: 'POST', headers: auth() })
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  const { url } = (await response.json()) as { url: string }
  console.log(to ? `${url}?to=${encodeURIComponent(route(to))}` : url)
  process.exit(0)
}

const target = route(flag('--to') ?? 'api/uploads')
const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
for (const file of args) {
  const type = types[file.split('.').pop()!.toLowerCase()]
  if (!type) throw new Error(`Not an image: ${file}`)
  const response = await fetch(base + target, { method: 'POST', headers: { 'content-type': type, ...auth() }, body: readFileSync(file) })
  if (!response.ok) throw new Error(`${file}: ${response.status} ${await response.text()}`)
  const answer = (await response.json()) as { url?: string }
  console.log(target === '/api/uploads' ? `![${basename(file).replace(/\.\w+$/, '')}](${answer.url})` : JSON.stringify(answer))
}
