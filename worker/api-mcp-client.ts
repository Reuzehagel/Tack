// An agent's side of worker/api-mcp-*.test.ts: its token, inserted before each test, and a real MCP client on /api/mcp.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { beforeEach } from 'vitest'
import { env, inStep } from './api-harness'
import { hashToken, newToken } from './auth'
import worker from './index'

export let token: string
beforeEach(async () => {
  token = newToken()
  await env.DB.prepare("INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1, ?)")
    .bind(await hashToken(token))
    .run()
})

export const fetchAs = (bearer: string) => (url: string | URL | Request, init?: RequestInit) => {
  const request = new Request(url, init)
  request.headers.set('authorization', `Bearer ${bearer}`)
  return worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
}

// query narrows the tools, like ?read_only=true or ?toolsets=all on the URL an agent is given.
export async function connect(query = '') {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`https://tack.test/api/mcp${query}`), { fetch: fetchAs(token) }))
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    await inStep()
    return result.isError ? { error: result.content[0]!.text } : (JSON.parse(result.content[0]!.text) as any)
  }
  return Object.assign(tool, { client })
}
