// Notification emails (TCK-146, migration 0042): a question asked of you, a mention and an issue assigned to you, from
// the Inbox triggers, each switched off in Preferences.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { background, call, comment, env, newIssue, rows } from './api-harness'

const send = vi.fn(async (_message: { to: string; subject: string; text: string }) => ({ messageId: 'm1' }))
const sent = async () => {
  await background()
  return send.mock.calls.map(([message]) => message)
}

beforeEach(async () => {
  send.mockClear()
  Object.assign(env, { EMAIL: { send }, EMAIL_FROM: 'tack@tack.test' })
  await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
  await rows(`UPDATE users SET email_settings = '{"question":true,"mention":true,"assigned":true}' WHERE id IN ('grace', 'alan', 'claude')`)
})
afterEach(() => {
  Object.assign(env, { EMAIL: undefined, EMAIL_FROM: '' })
})

describe('sending', () => {
  test('a mention, an assignment and a question each email the person, never the one who did it', async () => {
    const issue = await newIssue({ assigneeId: 'grace' })
    const mention = await comment(issue.number, '@Grace Hopper and @Ada Lovelace, a look?')
    await call('POST', `/api/issues/${issue.number}/questions`, {
      body: 'Ship it?',
      options: [
        { label: 'Ship', reason: 'It works' },
        { label: 'Wait', reason: 'Not yet' },
      ],
      askedOf: 'grace',
    })
    await call('PATCH', `/api/issues/${issue.number}`, { assigneeId: 'alan' })

    // Each request's emails go out in the background, so they may arrive in any order.
    const messages = await sent()
    expect(messages.map(({ to, subject }) => [to, subject]).sort()).toEqual([
      ['alan@tack.test', `Ada Lovelace assigned you ${issue.key}: An issue`],
      ['grace@tack.test', `Ada Lovelace asked you a question on ${issue.key}: An issue`],
      ['grace@tack.test', `Ada Lovelace assigned you ${issue.key}: An issue`],
      ['grace@tack.test', `Ada Lovelace mentioned you on ${issue.key}: An issue`],
    ])
    const text = (subject: string) => messages.find((message) => message.subject.includes(subject))!.text
    expect(text('mentioned')).toContain(`https://tack.test/issues/${issue.key.toLowerCase()}#comment-${mention.id}\n`)
    expect(text('question')).toContain('Ship it?\n\n1. Ship: It works\n2. Wait: Not yet\n')
  })

  test('agents get none, a refused email fails nothing, and no provider just empties the queue', async () => {
    await newIssue({ assigneeId: 'claude' })
    expect(await sent()).toEqual([])

    send.mockRejectedValueOnce(new Error('E_RECIPIENT_SUPPRESSED'))
    expect((await call('PATCH', '/api/issues/1', { assigneeId: 'grace' })).status).toBe(200)
    expect(await sent()).toHaveLength(1)

    Object.assign(env, { EMAIL: undefined, EMAIL_FROM: '' })
    await call('PATCH', '/api/issues/1', { assigneeId: 'alan' })
    await background()
    expect(await rows('SELECT * FROM email_deliveries')).toEqual([])
  })
})

describe('Preferences', () => {
  test('all are off until a person turns them on', async () => {
    expect((await call('GET', '/api/account/email')).body).toEqual({ enabled: true, question: false, mention: false, assigned: false })
    await comment((await newIssue({ assigneeId: 'grace' }, 'grace')).number, '@Ada Lovelace', { as: 'grace' })
    expect(await sent()).toEqual([])
    expect((await call('PUT', '/api/account/email', { mention: true })).body).toMatchObject({ question: false, mention: true })
    await comment(1, '@Ada Lovelace again', { as: 'grace' })
    expect((await sent()).map(({ to }) => to)).toEqual(['ada@tack.test'])
  })

  test('each kind switches off on its own, and only for that person', async () => {
    expect((await call('PUT', '/api/account/email', { mention: false }, { as: 'grace' })).body).toMatchObject({ mention: false, assigned: true })
    expect((await call('PUT', '/api/account/email', { assigned: false }, { as: 'grace' })).body).toMatchObject({ mention: false, assigned: false })
    expect((await call('PUT', '/api/account/email', { mention: 'no' })).status).toBe(400)
    expect((await call('PUT', '/api/account/email', {})).status).toBe(400)

    const issue = await newIssue({ assigneeId: 'grace' })
    await comment(issue.number, '@Grace Hopper @Alan Turing')
    expect((await sent()).map(({ to }) => to)).toEqual(['alan@tack.test'])
  })

  test('with no provider, enabled is false', async () => {
    Object.assign(env, { EMAIL: undefined, EMAIL_FROM: '' })
    expect((await call('GET', '/api/account/email')).body).toMatchObject({ enabled: false })
  })
})
