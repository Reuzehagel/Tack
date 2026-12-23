// An agent's one-time sign-in link (worker/agent-sign-in.ts), against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { SECRET, call, env, rows, signedIn } from './api-harness'
import { hashToken, newToken, verifySession } from './auth'
import worker from './index'

const TOKEN = newToken()

async function send(method: string, path: string, headers: Record<string, string> = {}) {
  const response = await worker.fetch(
    new Request(`https://tack.test${path}`, { method, headers }) as Request<unknown, IncomingRequestCfProperties>,
    env,
  )
  return { status: response.status, headers: response.headers, text: await response.text() }
}

async function addAgent(token = TOKEN) {
  await rows("INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('bot', 'bot@agents.invalid', 'Bot', 1, ?)", await hashToken(token))
}

// The path of a fresh link, as the agent gets it.
async function link(token = TOKEN) {
  const made = await send('POST', '/api/agent-sign-in', { authorization: `Bearer ${token}` })
  expect(made.status).toBe(201)
  const url = new URL(JSON.parse(made.text).url)
  expect(url.origin).toBe('https://tack.test')
  return url.pathname
}

const cookieOf = (answer: { headers: Headers }) => answer.headers.get('set-cookie')!.split(';')[0]!

describe('agent sign-in links', () => {
  test('the link signs the browser in as the agent for one day, then lands on /issues', async () => {
    await addAgent()
    const opened = await send('GET', await link())
    expect(opened.status).toBe(303)
    expect(opened.headers.get('location')).toBe('/issues')
    const setCookie = opened.headers.get('set-cookie')!
    expect(setCookie).toMatch(/HttpOnly; Secure; SameSite=Strict; Max-Age=86400$/)
    expect((await call('GET', '/api/session', undefined, { cookie: cookieOf(opened) })).body).toMatchObject({ id: 'bot', name: 'Bot' })

    // The signed expiry is a day out, so the cookie stops working then even if a browser keeps it.
    const value = cookieOf(opened).split('=')[1]
    expect(await verifySession(value, SECRET, Date.now() + 86_400_000 - 60_000)).toMatchObject({ userId: 'bot' })
    expect(await verifySession(value, SECRET, Date.now() + 86_400_000 + 1_000)).toBeUndefined()
  })

  test('a code works once, lasts a minute and is stored only as its hash', async () => {
    await addAgent()
    const path = await link()
    const code = path.split('/').pop()!
    // Whole seconds: a julianday is a double near 2.46 million days, so a difference of two is off by up to ~40 µs.
    const [stored] = await rows("SELECT code_hash, user_id, unixepoch(expires_at) - unixepoch('now') AS seconds FROM agent_sign_in_codes")
    expect(stored).toMatchObject({ code_hash: await hashToken(code), user_id: 'bot' })
    expect((stored as { seconds: number }).seconds).toBeGreaterThan(50)
    expect((stored as { seconds: number }).seconds).toBeLessThanOrEqual(60)
    expect(JSON.stringify(await rows('SELECT * FROM agent_sign_in_codes'))).not.toContain(code)

    expect((await send('GET', path)).status).toBe(303)
    expect(await send('GET', path)).toMatchObject({ status: 404, text: expect.stringContaining('pnpm tack signin-link') })

    const late = await link()
    await rows("UPDATE agent_sign_in_codes SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 seconds')")
    expect((await send('GET', late)).status).toBe(404)
    expect((await send('GET', '/api/sign-in/made-up')).status).toBe(404)
  })

  test("only an agent's own token makes a link: never a cookie or a person's token", async () => {
    await addAgent()
    const refused = { status: 403, text: expect.stringContaining("Only an agent's token") }
    expect(await send('POST', '/api/agent-sign-in', { cookie: await signedIn('ada') })).toMatchObject(refused)
    // A header that isn't a bearer token falls through to the cookie, which still doesn't count.
    expect(await send('POST', '/api/agent-sign-in', { cookie: await signedIn('ada'), authorization: 'Basic eDp5' })).toMatchObject(refused)
    expect(await send('POST', '/api/agent-sign-in', { cookie: await signedIn('bot') })).toMatchObject(refused)
    expect((await send('POST', '/api/agent-sign-in', { authorization: 'Bearer tack_wrong' })).status).toBe(401)

    const personToken = newToken()
    await rows("UPDATE users SET token_hash = ? WHERE id = 'ada'", await hashToken(personToken))
    expect(await send('POST', '/api/agent-sign-in', { authorization: `Bearer ${personToken}` })).toMatchObject(refused)
    expect(await rows('SELECT * FROM agent_sign_in_codes')).toEqual([])
  })

  test('?to= goes to a path on this site and refuses any other, keeping the code', async () => {
    await addAgent()
    const path = await link()
    for (const to of [
      '//evil.example',
      '/\\evil.example',
      '/.//evil.example/x',
      '/a/..//evil.example',
      'https://evil.example/issues',
      'javascript:alert(1)',
      'http://',
    ]) {
      expect((await send('GET', `${path}?to=${encodeURIComponent(to)}`)).status).toBe(400)
    }
    const opened = await send('GET', `${path}?to=${encodeURIComponent('/issues/tck-3?view=board#c1')}`)
    expect(opened.status).toBe(303)
    expect(opened.headers.get('location')).toBe('/issues/tck-3?view=board#c1')
  })

  test("signing out other devices gives an agent another day, not a person's 30", async () => {
    await addAgent()
    const cookie = cookieOf(await send('GET', await link()))
    const answer = await call('POST', '/api/account/sign-out-others', undefined, { cookie })
    expect(answer.headers.get('set-cookie')).toMatch(/; Max-Age=86400$/)
    expect(await verifySession(cookieOf(answer).split('=')[1], SECRET, Date.now() + 86_401_000)).toBeUndefined()
    const person = await call('POST', '/api/account/sign-out-others')
    expect(person.headers.get('set-cookie')).toMatch(/; Max-Age=2592000$/)
  })

  test('revoking or replacing the token, or deleting the agent, signs its browser out and voids its links', async () => {
    await addAgent()
    const signIn = async () => cookieOf(await send('GET', await link()))
    const session = async (cookie: string) => (await call('GET', '/api/session', undefined, { cookie })).status

    let cookie = await signIn()
    const replaced = await call('POST', '/api/agents/bot/token')
    expect(await session(cookie)).toBe(401)

    const token = replaced.body.token as string
    cookie = cookieOf(await send('GET', await link(token)))
    expect(await session(cookie)).toBe(200)
    const pending = await link(token)
    expect((await call('DELETE', '/api/agents/bot/token')).status).toBe(204)
    expect(await session(cookie)).toBe(401)
    expect((await send('GET', pending)).status).toBe(404)

    await rows("UPDATE users SET token_hash = ? WHERE id = 'bot'", await hashToken(TOKEN))
    cookie = await signIn()
    expect((await call('DELETE', '/api/members/bot')).status).toBe(204)
    expect(await session(cookie)).toBe(401)
  })
})
