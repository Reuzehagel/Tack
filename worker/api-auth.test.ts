// Signing in, your account, and failures, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test, vi } from 'vitest'
import { PASSWORD, passwordHash, env, signedIn, cookieFrom, call, pauseAt, rows, inOneMinute } from './api-harness'
import { SESSION_COOKIE } from './auth'

describe('signing in', () => {
  test('GET /api/health answers without a session', async () => {
    expect(await call('GET', '/api/health', undefined, { as: null })).toMatchObject({ status: 200, body: { ok: true } })
  })

  test('POST /api/login sets a session cookie for the right password only', async () => {
    const wrong = await call('POST', '/api/login', { email: 'ada@tack.test', password: 'wrong' }, { as: null, ip: 'login-1' })
    expect(wrong).toMatchObject({ status: 401, body: { error: 'Wrong email or password' } })
    const noPassword = await call('POST', '/api/login', { email: 'grace@tack.test', password: '' }, { as: null, ip: 'login-1' })
    expect(noPassword.status).toBe(401)

    const right = await call('POST', '/api/login', { email: ' ADA@tack.test ', password: PASSWORD }, { as: null, ip: 'login-1' })
    expect(right).toMatchObject({ status: 200, body: { id: 'ada', email: 'ada@tack.test', name: 'Ada Lovelace' } })
    expect(right.body).not.toHaveProperty('passwordHash')
    const cookie = cookieFrom(right)
    expect((await call('GET', '/api/session', undefined, { cookie })).body).toMatchObject({ id: 'ada' })
  })

  test('POST /api/login allows five tries a minute per IP', async () => {
    const attempt = (ip: string) => call('POST', '/api/login', { email: 'ada@tack.test', password: 'wrong' }, { as: null, ip })
    const answers = await inOneMinute(async (run) => {
      const tries = []
      for (let n = 0; n < 6; n++) tries.push(await attempt(`login-2-${run}`))
      return tries
    })
    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401, 401, 401, 429])
    expect(answers[5]!.body).toEqual({ error: expect.any(String) })
    expect((await attempt('login-3')).status).toBe(401)
  })

  test('POST /api/logout clears the cookie', async () => {
    const answer = await call('POST', '/api/logout')
    expect(answer.status).toBe(204)
    expect(answer.headers.get('set-cookie')).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`))
  })

  test('GET /api/session is the signed-in user, and nobody once they are deleted', async () => {
    expect((await call('GET', '/api/session')).body).toEqual({
      id: 'ada',
      email: 'ada@tack.test',
      name: 'Ada Lovelace',
      avatarUrl: null,
      admin: true,
    })
    expect((await call('GET', '/api/session', undefined, { as: 'grace' })).body.admin).toBe(false)
    expect((await call('GET', '/api/session', undefined, { as: null })).status).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: `${SESSION_COOKIE}=ada.9999999999.forged` })).status).toBe(401)
    await rows("DELETE FROM users WHERE id = 'grace'")
    expect((await call('GET', '/api/session', undefined, { as: 'grace' })).status).toBe(401)
  })
})

describe('your account', () => {
  test('PATCH /api/account changes your own name and picture, and everyone sees them', async () => {
    const saved = await call('PATCH', '/api/account', { name: '  Ada King ', avatarUrl: 'https://example.com/ada.png' })
    expect(saved).toMatchObject({
      status: 200,
      body: { id: 'ada', email: 'ada@tack.test', name: 'Ada King', avatarUrl: 'https://example.com/ada.png' },
    })
    expect((await call('GET', '/api/session')).body).toMatchObject({ name: 'Ada King', avatarUrl: 'https://example.com/ada.png' })
    expect((await call('GET', '/api/issues', undefined, { as: 'ada' })).body.users).toContainEqual({
      id: 'ada',
      name: 'Ada King',
      avatarUrl: 'https://example.com/ada.png',
      agent: false,
    })

    // A field left out keeps its value; null takes the picture away.
    expect((await call('PATCH', '/api/account', { avatarUrl: null })).body).toMatchObject({ name: 'Ada King', avatarUrl: null })
    expect(await rows("SELECT name FROM users WHERE id = 'grace'")).toEqual([{ name: 'Grace Hopper' }])
  })

  test('a name and a picture saved at the same moment both stay', async () => {
    const pause = pauseAt(/^UPDATE users SET name/)
    const first = call('PATCH', '/api/account', { name: 'Ada King' })
    await pause.reached
    await call('PATCH', '/api/account', { avatarUrl: 'https://example.com/ada.png' })
    pause.release()
    expect((await first).body).toMatchObject({ name: 'Ada King', avatarUrl: 'https://example.com/ada.png' })
  })

  test('a name is saved as one line that reads in order', async () => {
    expect((await call('PATCH', '/api/account', { name: 'Ada\r\nBcc: x\u0000 \u202egnik\u2069 👨‍👩‍👧' })).body.name).toBe('Ada Bcc: x  gnik 👨‍👩‍👧')
  })

  test('PATCH /api/account refuses a bad body with a 400 and saves none of it', async () => {
    const body = { name: '   ', avatarUrl: 'https://example.com/ada.png' }
    expect(await call('PATCH', '/api/account', body)).toMatchObject({ status: 400, body: { error: expect.any(String) } })
    expect((await call('GET', '/api/session')).body).toMatchObject({ name: 'Ada Lovelace', avatarUrl: null })
  })

  test('POST /api/account/password needs the current password, and five tries a minute', async () => {
    const answers = await inOneMinute(async (run) => {
      // Someone new each run, as the limit is per account.
      const id = `pat-${run}`
      await rows("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, 'Pat', ?)", id, `${id}@tack.test`, await passwordHash)
      const change = (currentPassword: string, newPassword = 'a brand new passphrase') =>
        call('POST', '/api/account/password', { currentPassword, newPassword }, { as: id })
      const login = (password: string) => call('POST', '/api/login', { email: `${id}@tack.test`, password }, { as: null, ip: `password-${run}` })
      return [
        await change('wrong'),
        await change(PASSWORD, 'too short'),
        await change(PASSWORD),
        await login(PASSWORD),
        await login('a brand new passphrase'),
        // Every try counts, whatever its answer: the three changes above and two more make five.
        await change('wrong'),
        await change('wrong'),
        await change('wrong'),
      ]
    })
    expect(answers.map(({ status }) => status)).toEqual([403, 400, 204, 401, 200, 403, 403, 429])
    expect(answers[0]!.body).toEqual({ error: 'Your current password is wrong.' })
  })

  test('a password change signs out every other session, and this browser gets a new cookie', async () => {
    await rows("INSERT INTO users (id, email, name, password_hash) VALUES ('lin', 'lin@tack.test', 'Lin', ?)", await passwordHash)
    // Every device's cookie looks like this one: the same user at the same version.
    const here = await signedIn('lin')
    const ada = await signedIn('ada')
    const change = (currentPassword: string, cookie: string) =>
      call('POST', '/api/account/password', { currentPassword, newPassword: 'a brand new passphrase' }, { cookie })
    const session = async (cookie: string) => (await call('GET', '/api/session', undefined, { cookie })).status

    const changed = await change(PASSWORD, here)
    expect(changed.status).toBe(204)
    const renewed = cookieFrom(changed)
    expect(await session(here)).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: renewed })).body).toMatchObject({ id: 'lin' })
    // Someone else's sessions are untouched, and a refused change signs nobody out.
    expect(await session(ada)).toBe(200)
    expect((await change('wrong', renewed)).status).toBe(403)
    expect(await session(renewed)).toBe(200)
  })

  test('POST /api/account/sign-out-others signs out every other session and keeps this one', async () => {
    // Every device's cookie looks like this one: the same user at the same version.
    const here = await signedIn('ada')
    const session = async (cookie: string) => (await call('GET', '/api/session', undefined, { cookie })).status

    const answer = await call('POST', '/api/account/sign-out-others', undefined, { cookie: here })
    expect(answer.status).toBe(204)
    const renewed = cookieFrom(answer)
    expect(await session(here)).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: renewed })).body).toMatchObject({ id: 'ada' })
    // The password stays, and signing in again works.
    const login = await call('POST', '/api/login', { email: 'ada@tack.test', password: PASSWORD }, { as: null, ip: 'others-1' })
    expect(await session(cookieFrom(login))).toBe(200)
    expect((await call('POST', '/api/account/sign-out-others', undefined, { as: null })).status).toBe(401)
  })

  test("POST /api/account/password can't give a password to an account that has none", async () => {
    const answer = await call('POST', '/api/account/password', { currentPassword: '', newPassword: 'a brand new passphrase' }, { as: 'grace' })
    expect(answer.status).toBe(403)
    expect(await rows("SELECT password_hash FROM users WHERE id = 'grace'")).toEqual([{ password_hash: null }])
  })
})

describe('signing up', () => {
  const account = { name: '  New Person ', password: 'a long enough password' }

  test('POST /api/setup makes the first account only while nobody can sign in, and signs it in', async () => {
    expect((await call('GET', '/api/setup', undefined, { as: null })).body).toEqual({ needed: false })
    const first = { email: 'first@tack.test', ...account }
    expect(await call('POST', '/api/setup', first, { as: null, ip: 'setup-1' })).toMatchObject({ status: 409 })

    await rows('UPDATE users SET password_hash = NULL')
    expect((await call('GET', '/api/setup', undefined, { as: null })).body).toEqual({ needed: true })
    expect((await call('POST', '/api/setup', { ...first, email: 'no-at-sign' }, { as: null, ip: 'setup-1' })).status).toBe(400)
    expect((await call('POST', '/api/setup', { ...first, password: 'short' }, { as: null, ip: 'setup-1' })).status).toBe(400)

    const made = await call('POST', '/api/setup', first, { as: null, ip: 'setup-1' })
    expect(made).toMatchObject({ status: 201, body: { email: 'first@tack.test', name: 'New Person' } })
    expect((await call('GET', '/api/session', undefined, { cookie: cookieFrom(made) })).body).toMatchObject({ email: 'first@tack.test', admin: true })
    expect((await call('GET', '/api/setup', undefined, { as: null })).body).toEqual({ needed: false })
    expect((await call('POST', '/api/setup', { ...first, email: 'second@tack.test' }, { as: null, ip: 'setup-1' })).status).toBe(409)
  })

  test('an invite link makes one account, once, and signs it in', async () => {
    for (const email of ['nope', 'a,b@c.d', 'a@b<x>']) expect((await call('POST', '/api/invites', { email })).status, email).toBe(400)
    expect(await call('POST', '/api/invites', { email: 'ADA@tack.test' })).toMatchObject({ status: 409 })

    const invited = await call('POST', '/api/invites', { email: ' new@tack.test ' })
    expect(invited).toMatchObject({ status: 201, body: { invite: { email: 'new@tack.test', invitedBy: 'ada' }, token: expect.any(String) } })
    expect((await call('GET', '/api/invites')).body).toEqual([invited.body.invite])
    const { token } = invited.body
    expect((await call('GET', `/api/join/${token}`, undefined, { as: null })).body).toEqual({ email: 'new@tack.test' })

    const join = (body: object) => call('POST', '/api/join', body, { as: null, ip: 'join-1' })
    expect((await join({ token, name: account.name, password: 'short' })).status).toBe(400)
    expect((await join({ token: 'wrong', ...account })).status).toBe(404)
    const joined = await join({ token, ...account })
    expect(joined).toMatchObject({ status: 201, body: { email: 'new@tack.test', name: 'New Person' } })
    expect((await call('GET', '/api/session', undefined, { cookie: cookieFrom(joined) })).body).toMatchObject({
      email: 'new@tack.test',
      admin: false,
    })
    expect((await join({ token, ...account })).status).toBe(404)
    expect((await call('GET', '/api/invites')).body).toEqual([])
  })

  test("an invite to someone who can't sign in yet gives them that account", async () => {
    const { token } = (await call('POST', '/api/invites', { email: 'grace@tack.test' })).body
    const joined = await call('POST', '/api/join', { token, ...account }, { as: null, ip: 'join-2' })
    expect(joined).toMatchObject({ status: 201, body: { id: 'grace', name: 'New Person' } })
  })

  test('an invite ends when its email gets in another way, or its account is deleted', async () => {
    const pending = async () => (await call('GET', '/api/invites')).body.length
    const invited = (await call('POST', '/api/invites', { email: 'GRACE@tack.test' })).body.token
    const { code } = (await call('POST', '/api/members/grace/reset-link')).body
    expect((await call('POST', '/api/reset', { code, password: account.password }, { as: null, ip: 'ends-1' })).status).toBe(200)
    expect(await pending()).toBe(0)
    expect((await call('GET', `/api/join/${invited}`, undefined, { as: null })).status).toBe(404)

    const { token } = (await call('POST', '/api/invites', { email: 'alan@tack.test' })).body
    expect((await call('DELETE', '/api/members/alan')).status).toBe(204)
    expect(await pending()).toBe(0)
    expect((await call('POST', '/api/join', { token, ...account }, { as: null, ip: 'ends-1' })).status).toBe(404)
  })

  test("a link that isn't valid percent-encoding is a dead one", async () => {
    expect((await call('GET', '/api/join/%ZZ', undefined, { as: null })).status).toBe(404)
    expect((await call('GET', '/api/reset/%ZZ', undefined, { as: null })).status).toBe(404)
  })

  test('inviting again replaces the link; an expired or revoked one stops working', async () => {
    const first = (await call('POST', '/api/invites', { email: 'new@tack.test' })).body
    const second = (await call('POST', '/api/invites', { email: 'new@tack.test' })).body
    expect(second.invite.id).toBe(first.invite.id)
    expect((await call('GET', `/api/join/${first.token}`, undefined, { as: null })).status).toBe(404)
    expect((await call('GET', `/api/join/${second.token}`, undefined, { as: null })).status).toBe(200)

    await rows("UPDATE invites SET expires_at = '2000-01-01'")
    expect((await call('GET', `/api/join/${second.token}`, undefined, { as: null })).status).toBe(404)
    expect((await call('POST', '/api/join', { token: second.token, ...account }, { as: null, ip: 'join-3' })).status).toBe(404)

    expect((await call('DELETE', `/api/invites/${second.invite.id}`)).status).toBe(204)
    expect((await call('DELETE', `/api/invites/${second.invite.id}`)).status).toBe(404)
  })

  test('with a sender address the invite is emailed, and a refused email still answers the link', async () => {
    expect((await call('GET', '/api/email')).body).toEqual({ enabled: false })
    expect((await call('POST', '/api/invites', { email: 'new@tack.test' })).body).toMatchObject({ sent: false })

    const send = vi.fn(async (_message: object) => ({ messageId: 'm1' }))
    Object.assign(env, { EMAIL: { send }, EMAIL_FROM: 'tack@tack.test' })
    try {
      expect((await call('GET', '/api/email')).body).toEqual({ enabled: true })
      const sent = await call('POST', '/api/invites', { email: 'new@tack.test' })
      expect(sent).toMatchObject({ status: 201, body: { sent: true } })
      expect(send).toHaveBeenCalledWith({
        from: { email: 'tack@tack.test', name: 'Tack' },
        to: 'new@tack.test',
        subject: 'Ada Lovelace invited you to Tack',
        text: expect.stringContaining(`https://tack.test/join/${sent.body.token}\n`),
      })

      send.mockRejectedValueOnce(new Error('E_RECIPIENT_SUPPRESSED'))
      const refused = await call('POST', '/api/invites', { email: 'new@tack.test' })
      expect(refused).toMatchObject({ status: 201, body: { sent: false, emailError: 'E_RECIPIENT_SUPPRESSED', token: expect.any(String) } })
      expect((await call('GET', `/api/join/${refused.body.token}`, undefined, { as: null })).status).toBe(200)
    } finally {
      Object.assign(env, { EMAIL: undefined, EMAIL_FROM: '' })
    }
  })

  test("agents can't invite people, and nobody signed out can list invites", async () => {
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    expect((await call('POST', '/api/invites', { email: 'new@tack.test' }, { as: 'claude' })).status).toBe(403)
    expect((await call('POST', '/api/invites', { email: 'claude@agents.invalid' })).status).toBe(409)
    expect((await call('GET', '/api/invites', undefined, { as: null })).status).toBe(401)
  })
})

describe('admins', () => {
  const asGrace = { as: 'grace' }

  test('only admins invite, manage members and agents, and change the GitHub link; every person reads and merges', async () => {
    for (const [method, path, body] of [
      ['GET', '/api/invites'],
      ['POST', '/api/invites', { email: 'new@tack.test' }],
      ['GET', '/api/agents'],
      ['POST', '/api/agents', { name: 'Bot' }],
      ['DELETE', '/api/members/alan'],
      ['PATCH', '/api/members/alan', { admin: true }],
      ['PATCH', '/api/github', { autoStatus: true }],
      ['DELETE', '/api/github'],
      ['POST', '/api/github/manifest', {}],
      ['POST', '/api/github/sync'],
      ['POST', '/api/github/repos/1/pull-requests'],
    ] as const) {
      expect(await call(method, path, body, asGrace), `${method} ${path}`).toMatchObject({
        status: 403,
        body: { error: expect.stringMatching(/^Only admins can /) },
      })
    }
    expect((await call('GET', '/api/members', undefined, asGrace)).status).toBe(200)
    expect((await call('GET', '/api/github', undefined, asGrace)).status).toBe(200)
    expect((await call('POST', '/api/github/user', undefined, asGrace)).status).not.toBe(403)
    expect((await call('POST', '/api/github/pull-requests/merge', { repo: 'a/b', number: 1 }, asGrace)).status).not.toBe(403)
  })

  test('an admin grants the role and takes it away, never to an agent and never from the last admin', async () => {
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    expect((await call('PATCH', '/api/members/grace', { admin: 'yes' })).status).toBe(400)
    expect((await call('PATCH', '/api/members/claude', { admin: true })).status).toBe(400)
    expect((await call('PATCH', '/api/members/nobody', { admin: true })).status).toBe(404)
    expect(await call('PATCH', '/api/members/ada', { admin: false })).toMatchObject({
      status: 409,
      body: { error: 'Make someone else who can sign in an admin first' },
    })

    expect((await call('PATCH', '/api/members/grace', { admin: true })).status).toBe(204)
    // Grace has no password yet, so Ada is still the only admin who can do anything.
    expect((await call('PATCH', '/api/members/ada', { admin: false })).status).toBe(409)
    await rows("UPDATE users SET password_hash = ? WHERE id = 'grace'", await passwordHash)
    const admins = (await call('GET', '/api/members')).body.filter((member: { admin: boolean }) => member.admin)
    expect(admins.map((member: { id: string }) => member.id)).toEqual(['ada', 'grace'])
    expect((await call('GET', '/api/agents', undefined, asGrace)).status).toBe(200)

    expect((await call('PATCH', '/api/members/ada', { admin: false })).status).toBe(204)
    expect((await call('GET', '/api/agents')).status).toBe(403)
    expect((await call('PATCH', '/api/members/grace', { admin: false }, asGrace)).status).toBe(409)
  })

  test('two admins deleting each other at the same moment leave one', async () => {
    await rows("UPDATE users SET password_hash = ?, is_admin = 1 WHERE id = 'grace'", await passwordHash)
    const pause = pauseAt(/^UPDATE users SET is_admin = 0/)
    const first = call('DELETE', '/api/members/grace')
    await pause.reached
    expect((await call('DELETE', '/api/members/ada', undefined, asGrace)).status).toBe(204)
    pause.release()
    expect((await first).status).toBe(409)
    expect(await rows('SELECT id FROM users WHERE is_admin = 1')).toEqual([{ id: 'grace' }])
    expect((await call('DELETE', '/api/members/nobody', undefined, asGrace)).status).toBe(404)
  })

  test("an agent's token gets the agents' 403 on members, whatever its role", async () => {
    await rows("INSERT INTO users (id, email, name, is_agent, is_admin) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1, 1)")
    expect(await call('DELETE', '/api/members/grace', undefined, { as: 'claude' })).toMatchObject({
      status: 403,
      body: { error: "Agents can't manage members" },
    })
  })
})

describe('password reset links', () => {
  const link = (id: string, as = 'ada') => call('POST', `/api/members/${id}/reset-link`, undefined, { as })
  const reset = (body: object) => call('POST', '/api/reset', body, { as: null, ip: 'reset-1' })

  test('an admin makes a link for a person, which sets their password once, signs them in and everywhere else out', async () => {
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    expect((await link('grace', 'alan')).status).toBe(403)
    expect((await link('claude')).status).toBe(400)
    expect((await link('nobody')).status).toBe(404)

    const before = await signedIn('grace')
    const { status, body } = await link('grace')
    expect(status).toBe(201)
    expect((await call('GET', `/api/reset/${body.code}`, undefined, { as: null })).body).toEqual({ email: 'grace@tack.test' })
    expect((await call('GET', '/api/reset/grace.0.9999999999.forged', undefined, { as: null })).status).toBe(404)
    expect((await reset({ code: body.code, password: 'short' })).status).toBe(400)
    expect((await reset({ code: body.code })).status).toBe(400)

    const done = await reset({ code: body.code, password: 'a brand new passphrase' })
    expect(done).toMatchObject({ status: 200, body: { id: 'grace', email: 'grace@tack.test' } })
    expect((await call('GET', '/api/session', undefined, { cookie: cookieFrom(done) })).body).toMatchObject({ id: 'grace' })
    expect((await call('GET', '/api/session', undefined, { cookie: before })).status).toBe(401)
    const login = await call('POST', '/api/login', { email: 'grace@tack.test', password: 'a brand new passphrase' }, { as: null, ip: 'reset-2' })
    expect(login.status).toBe(200)

    expect((await reset({ code: body.code, password: 'another new passphrase' })).status).toBe(404)
    expect((await call('GET', `/api/reset/${body.code}`, undefined, { as: null })).status).toBe(404)
  })

  test('a link stops working after a day, or once its person signs out everywhere', async () => {
    const { code } = (await link('ada')).body
    await call('POST', '/api/account/sign-out-others')
    expect((await reset({ code, password: 'a brand new passphrase' })).status).toBe(404)

    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] })
    try {
      const fresh = (await link('ada')).body.code
      vi.setSystemTime(Date.now() + 86_401_000)
      expect((await call('GET', `/api/reset/${fresh}`, undefined, { as: null })).status).toBe(404)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('failures', () => {
  test('an unknown route is a JSON 404, and every /api route but health and login needs a session', async () => {
    expect(await call('GET', '/api/nope')).toMatchObject({ status: 404, body: { error: 'Not found' } })
    expect((await call('GET', '/api/issues', undefined, { as: null })).status).toBe(401)
    expect((await call('GET', '/api/documents', undefined, { as: null })).status).toBe(401)
  })

  test('a database error is a JSON 500, with the details only in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await env.DB.prepare('ALTER TABLE labels RENAME TO labels_gone').run()
    try {
      const answer = await call('GET', '/api/issues')
      expect(answer).toMatchObject({ status: 500, body: { error: expect.any(String) } })
      expect(answer.body.error).not.toMatch(/labels|SQLITE/)
      expect(log).toHaveBeenCalledWith('GET /api/issues failed', expect.objectContaining({ message: expect.stringMatching(/no such table: labels/) }))
    } finally {
      await env.DB.prepare('ALTER TABLE labels_gone RENAME TO labels').run()
      log.mockRestore()
    }
  })
})
