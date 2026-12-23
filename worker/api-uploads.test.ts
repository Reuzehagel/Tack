// Uploads and the daily sweep, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { env, signedIn, call, newIssue, comment } from './api-harness'
import { hashToken, newToken } from './auth'
import worker from './index'

describe('uploads', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const send = async (request: Request, as: string | null) => {
    if (as) request.headers.set('cookie', await signedIn(as))
    return worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
  }
  const upload = async (body: BodyInit, { as = 'ada' as string | null, type = 'image/png' } = {}) => {
    const response = await send(new Request('https://tack.test/api/uploads', { method: 'POST', headers: { 'content-type': type }, body }), as)
    return { status: response.status, body: (await response.json()) as { url?: string; error?: string } }
  }
  const download = (path: string, as: string | null = 'ada') => send(new Request(`https://tack.test${path}`), as)
  const stored = async () => (await env.UPLOADS.list()).objects.length

  test('POST /api/uploads stores an image and GET serves it back to signed-in people only', async () => {
    // The claimed type doesn't count: the bytes say PNG.
    const created = await upload(png, { type: 'text/html' })
    expect(created.status).toBe(201)
    expect(created.body.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/)

    const served = await download(created.body.url!, 'grace')
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(served.headers.get('x-content-type-options')).toBe('nosniff')
    expect(served.headers.get('cache-control')).toMatch(/^private/)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)

    expect((await download(created.body.url!, null)).status).toBe(401)
    expect((await download('/api/uploads/00000000-0000-0000-0000-000000000000')).status).toBe(404)
  })

  test('POST /api/uploads takes PNG, JPEG, GIF and WebP only, up to 10 MB, from signed-in people', async () => {
    const before = await stored()
    expect((await upload(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).status).toBe(201)
    expect((await upload(new TextEncoder().encode('GIF89a...'))).status).toBe(201)
    expect((await upload(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).status).toBe(201)

    const svg = await upload('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', { type: 'image/svg+xml' })
    expect(svg).toMatchObject({ status: 415, body: { error: expect.any(String) } })
    expect((await upload(new Uint8Array())).status).toBe(415)
    const big = new Uint8Array(10 * 1024 * 1024 + 1)
    big.set(png)
    expect((await upload(big)).status).toBe(413)
    expect((await upload(png, { as: null })).status).toBe(401)
    expect(await stored()).toBe(before + 3)
  })

  // The daily sweep, run as the Cron Trigger runs it, at a time of the test's choosing.
  const DAY = 24 * 60 * 60 * 1000
  const sweep = (at: number) => worker.scheduled!({ scheduledTime: at, cron: '0 3 * * *', noRetry() {} } as ScheduledController, env)
  const exists = async (url: string) =>
    (await env.UPLOADS.head(url.split('/').pop()!)) !== null &&
    (await env.DB.prepare('SELECT 1 FROM uploads WHERE id = ?').bind(url.split('/').pop()).first()) !== null
  const markdown = (url: string) => `Look: ![shot](${url})`

  test('the sweep deletes an upload no text uses once it is two days old, and keeps a new one', async () => {
    const { body } = await upload(png)
    await sweep(Date.now() + DAY)
    expect(await exists(body.url!)).toBe(true)
    await sweep(Date.now() + 2 * DAY + 60_000)
    expect(await exists(body.url!)).toBe(false)
    expect((await download(body.url!)).status).toBe(404)
  })

  test('POST /api/account/avatar makes an image your picture, which the sweep keeps until it stops being one', async () => {
    const set = await send(new Request('https://tack.test/api/account/avatar', { method: 'POST', body: png }), 'ada')
    expect(set.status).toBe(200)
    const me = (await set.json()) as { id: string; avatarUrl: string }
    expect(me).toMatchObject({ id: 'ada', avatarUrl: expect.stringMatching(/^\/api\/uploads\/[0-9a-f-]{36}$/) })
    expect((await send(new Request('https://tack.test/api/account/avatar', { method: 'POST', body: 'not an image' }), 'ada')).status).toBe(415)

    await sweep(Date.now() + 3 * DAY)
    expect(await exists(me.avatarUrl)).toBe(true)
    expect((await call('PATCH', '/api/account', { avatarUrl: null })).status).toBe(200)
    await sweep(Date.now() + 6 * DAY)
    expect(await exists(me.avatarUrl)).toBe(false)
  })

  test("POST and DELETE /api/agents/:id/avatar set and remove an agent's picture, for people only", async () => {
    const token = newToken()
    await env.DB.prepare("INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1, ?)")
      .bind(await hashToken(token))
      .run()
    const avatar = (id: string, method: string, body?: BodyInit) => new Request(`https://tack.test/api/agents/${id}/avatar`, { method, body })

    const set = await send(avatar('claude', 'POST', png), 'ada')
    expect(set.status).toBe(200)
    const agent = (await set.json()) as { avatarUrl: string }
    expect(agent).toMatchObject({
      id: 'claude',
      name: 'Claude',
      connected: true,
      avatarUrl: expect.stringMatching(/^\/api\/uploads\/[0-9a-f-]{36}$/),
    })
    expect((await call('GET', '/api/issues')).body.users).toContainEqual({ id: 'claude', name: 'Claude', avatarUrl: agent.avatarUrl, agent: true })

    expect((await send(avatar('claude', 'POST', 'not an image'), 'ada')).status).toBe(415)
    // A person isn't an agent, and nobody stores a file for an agent that isn't there.
    const before = await stored()
    expect((await send(avatar('grace', 'POST', png), 'ada')).status).toBe(404)
    expect((await send(avatar('nobody', 'DELETE'), 'ada')).status).toBe(404)
    expect(await stored()).toBe(before)
    // An agent changes its own picture through /api/account/avatar, never another agent's here.
    const asAgent = avatar('claude', 'POST', png)
    asAgent.headers.set('authorization', `Bearer ${token}`)
    expect((await send(asAgent, null)).status).toBe(403)

    await sweep(Date.now() + 3 * DAY)
    expect(await exists(agent.avatarUrl)).toBe(true)
    const removed = await send(avatar('claude', 'DELETE'), 'ada')
    expect(await removed.json()).toMatchObject({ id: 'claude', avatarUrl: null })
    await sweep(Date.now() + 6 * DAY)
    expect(await exists(agent.avatarUrl)).toBe(false)
  })

  test('the sweep keeps an upload a description, comment, reply or document uses, however old', async () => {
    const urls = await Promise.all([1, 2, 3, 4].map(async () => (await upload(png)).body.url!))
    const issue = await newIssue({ description: markdown(urls[0]!) })
    const parent = await comment(issue.number, markdown(urls[1]!))
    await comment(issue.number, markdown(urls[2]!), { parentId: parent.id })
    expect((await call('POST', '/api/documents', { title: 'Notes', content: markdown(urls[3]!) })).status).toBe(201)
    await sweep(Date.now() + 30 * DAY)
    for (const url of urls) expect(await exists(url)).toBe(true)
  })

  test('an image two texts share survives one of them being deleted', async () => {
    const { body } = await upload(png)
    const first = (await call('POST', '/api/documents', { title: 'One', content: markdown(body.url!) })).body
    await call('POST', '/api/documents', { title: 'Two', content: markdown(body.url!) })
    expect((await call('DELETE', `/api/documents/${first.id}`)).status).toBe(204)
    await sweep(Date.now() + 30 * DAY)
    expect(await exists(body.url!)).toBe(true)
  })

  test('an image taken out of its text stays two days from the last sweep that saw it, then goes', async () => {
    const { body } = await upload(png)
    const document = (await call('POST', '/api/documents', { title: 'Draft', content: markdown(body.url!) })).body
    const seen = Date.now() + 10 * DAY
    await sweep(seen)
    await call('PATCH', `/api/documents/${document.id}`, { content: 'No picture after all' })
    await sweep(seen + DAY)
    expect(await exists(body.url!)).toBe(true)
    await sweep(seen + 2 * DAY + 60_000)
    expect(await exists(body.url!)).toBe(false)
  })

  test('POST /api/dev/sweep-uploads exists only under pnpm dev on localhost', async () => {
    const { body } = await upload(png)
    await env.DB.prepare("UPDATE uploads SET last_seen = '2000-01-01'").run()
    expect((await call('POST', '/api/dev/sweep-uploads')).status).toBe(404)
    const deployed = { ...env, DEV_AUTO_SIGN_IN: 'ada@tack.test' } as unknown as Env
    const run = (host: string) =>
      worker.fetch(
        new Request(`https://${host}/api/dev/sweep-uploads`, { method: 'POST' }) as Request<unknown, IncomingRequestCfProperties>,
        deployed,
      )
    expect((await run('tack.example.com')).status).toBe(401)
    expect(await exists(body.url!)).toBe(true)
    expect(await (await run('localhost')).json()).toEqual({ deleted: [body.url!.split('/').pop()] })
    expect(await exists(body.url!)).toBe(false)
  })
})
