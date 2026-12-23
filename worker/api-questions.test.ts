// Questions (TCK-28, migration 0032), against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { activity, call, comment, newIssue, notifications, pauseAt, rows } from './api-harness'

const options = [
  { label: 'Approve', reason: 'The law reads right' },
  { label: 'Change', reason: 'Something is off' },
]
async function ask(fields: Record<string, unknown> = {}, as = 'ada') {
  const asked = await call('POST', '/api/issues/1/questions', { body: 'Approve the law?', options, askedOf: 'grace', ...fields }, { as })
  expect(asked.status).toBe(201)
  return asked.body as { id: number; answer: unknown; blocking: boolean }
}
const answer = (id: number, body: unknown, as = 'grace') => call('POST', `/api/issues/1/questions/${id}/answer`, body, { as })

describe('asking', () => {
  test('POST /api/issues/:number/questions writes the comment and its question, mentioning the person asked', async () => {
    await newIssue()
    const question = await ask({ body: ' Approve the law? ' })
    expect(question).toEqual({
      id: 2,
      issueNumber: 1,
      key: 'TCK-1',
      title: 'An issue',
      body: 'Approve the law?',
      createdAt: expect.any(String),
      askedBy: 'ada',
      askedOf: 'grace',
      options,
      blocking: true,
      answer: null,
      withdrawnAt: null,
      withdrawnBy: null,
    })
    expect(await notifications(question.id)).toEqual([{ who: 'grace', reason: 'mention' }])
    expect((await activity(1)).at(-1)).toMatchObject({
      id: question.id,
      kind: 'comment',
      mentions: ['grace'],
      question: { askedOf: 'grace', answer: null },
    })
    expect((await ask({ blocking: false })).blocking).toBe(false)
  })

  test('only a person can be asked, on an issue that exists, with a valid body', async () => {
    await newIssue()
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    expect((await call('POST', '/api/issues/1/questions', { body: 'Hm?', options, askedOf: 'claude' })).body).toEqual({
      error: 'Only people can be asked, not agents',
    })
    expect((await call('POST', '/api/issues/1/questions', { body: 'Hm?', options, askedOf: 'nobody' })).status).toBe(400)
    expect((await call('POST', '/api/issues/9/questions', { body: 'Hm?', options, askedOf: 'grace' })).status).toBe(404)
    expect((await call('POST', '/api/issues/1/questions', { body: 'Hm?', options: options.slice(1), askedOf: 'grace' })).status).toBe(400)
    expect(await rows('SELECT * FROM questions')).toEqual([])
  })

  test('editing the question keeps it mentioning the person asked', async () => {
    await newIssue()
    const { id } = await ask()
    const edited = await call('PATCH', `/api/issues/1/comments/${id}`, { body: 'Approve the law, @Alan Turing?' })
    expect(edited.body.mentions).toEqual(['grace', 'alan'])
  })
})

describe('answering', () => {
  test('one click: an option becomes a reply with its label, and the asker is told', async () => {
    await newIssue()
    const { id } = await ask()
    const answered = await answer(id, { option: 1 })
    expect(answered.status).toBe(200)
    expect(answered.body.answer).toEqual({ eventId: id + 1, option: 1, label: 'Change', body: 'Change', at: expect.any(String), relayedBy: null })
    expect((await activity(1)).at(-1)).toMatchObject({ id: id + 1, parentId: id, body: 'Change' })
    expect(await notifications(id + 1)).toEqual([{ who: 'ada', reason: 'reply' }])
  })

  test("answering archives the answerer's notifications on that issue, and anything new brings them back (TCK-42)", async () => {
    await newIssue()
    const { id } = await ask()
    const inbox = async () =>
      (await call('GET', '/api/inbox', undefined, { as: 'grace' })).body as { readAt: string | null; archivedAt: string | null }[]
    expect(await inbox()).toEqual([expect.objectContaining({ readAt: null, archivedAt: null })])

    await answer(id, { option: 0 })
    expect(await inbox()).toEqual([expect.objectContaining({ readAt: expect.any(String), archivedAt: expect.any(String) })])
    expect(await notifications(id + 1)).toEqual([{ who: 'ada', reason: 'reply' }])

    await comment(1, 'Thanks, @Grace Hopper')
    expect((await inbox())[0]).toMatchObject({ readAt: null, archivedAt: null })
  })

  test('in your own words, and again: the question points at the latest answer, the feed keeps both', async () => {
    await newIssue()
    const { id } = await ask()
    await answer(id, { option: 0 })
    const again = await answer(id, { body: ' Neither: split the law ' })
    expect(again.body.answer).toMatchObject({ option: null, label: null, body: 'Neither: split the law' })
    expect((await activity(1)).filter((event) => (event as { parentId?: number }).parentId === id)).toHaveLength(2)
  })

  test('only the person asked can answer, not a withdrawn question, and with a valid body', async () => {
    await newIssue()
    const { id } = await ask()
    expect((await answer(id, { option: 0 }, 'ada')).status).toBe(403)
    expect((await answer(id, { option: 0 }, 'alan')).status).toBe(403)
    expect((await answer(id, { option: 2 })).body).toEqual({ error: 'option must be a whole number from 0 to 1' })
    expect((await answer(id, { option: 0, body: 'Both' })).status).toBe(400)
    expect((await call('POST', `/api/issues/1/questions/${id + 7}/answer`, { option: 0 }, { as: 'grace' })).status).toBe(404)
    await call('DELETE', `/api/issues/1/questions/${id}`)
    expect((await answer(id, { option: 0 })).status).toBe(409)
  })

  test("relaying (TCK-102): only the asker, only while open; its own reply, the person asked's Inbox moves as for a click", async () => {
    await newIssue()
    const { id } = await ask()
    const relay = (body: unknown, as = 'ada') => call('POST', `/api/issues/1/questions/${id}/relay`, body, { as })
    expect((await relay({ option: 0 }, 'grace')).status).toBe(403)
    expect((await relay({ option: 0 }, 'alan')).status).toBe(403)
    expect((await relay({ option: 2 })).status).toBe(400)

    const relayed = await relay({ body: ' Split it ' })
    expect(relayed.body.answer).toEqual({ eventId: id + 1, option: null, label: null, body: 'Split it', at: expect.any(String), relayedBy: 'ada' })
    expect((await activity(1)).at(-1)).toMatchObject({ id: id + 1, userId: 'ada', parentId: id, question: null })
    expect((await call('GET', '/api/questions')).body).toEqual([])
    expect((await call('GET', '/api/inbox', undefined, { as: 'grace' })).body).toEqual([expect.objectContaining({ archivedAt: expect.any(String) })])
    expect((await relay({ option: 0 })).body).toEqual({ error: 'This question is answered' })

    // The person asked can still answer in Tack, which replaces the relayed answer.
    expect((await answer(id, { option: 1 })).body.answer).toMatchObject({ label: 'Change', relayedBy: null })
  })

  test('deleting the answer reopens the question; deleting the question deletes it and its answers', async () => {
    await newIssue()
    const { id } = await ask()
    const { body } = await answer(id, { option: 0 })
    expect((await call('DELETE', `/api/issues/1/comments/${body.answer.eventId}`, undefined, { as: 'grace' })).status).toBe(204)
    expect((await call('GET', '/api/questions')).body).toEqual([expect.objectContaining({ id, answer: null })])

    await answer(id, { option: 0 })
    expect((await call('DELETE', `/api/issues/1/comments/${id}`)).status).toBe(204)
    expect(await rows('SELECT * FROM questions')).toEqual([])
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created'])
  })
})

describe('withdrawing', () => {
  test('the asker or the person asked withdraws an open question; nobody else, and not an answered one', async () => {
    await newIssue()
    const first = await ask()
    expect((await call('DELETE', `/api/issues/1/questions/${first.id}`, undefined, { as: 'alan' })).status).toBe(403)
    const withdrawn = await call('DELETE', `/api/issues/1/questions/${first.id}`, undefined, { as: 'grace' })
    expect(withdrawn.body).toMatchObject({ withdrawnAt: expect.any(String), withdrawnBy: 'grace' })
    expect((await call('DELETE', `/api/issues/1/questions/${first.id}`)).body.withdrawnBy).toBe('grace')

    const second = await ask()
    expect((await call('DELETE', `/api/issues/1/questions/${second.id}`)).body.withdrawnBy).toBe('ada')
    const third = await ask()
    await answer(third.id, { option: 0 })
    expect((await call('DELETE', `/api/issues/1/questions/${third.id}`)).status).toBe(409)
  })

  test('of a relayed answer, another and a withdrawal at once, only the first counts (TCK-220)', async () => {
    await newIssue()
    for (const winner of ['relay', 'withdraw']) {
      const { id } = (await call('POST', '/api/issues/1/questions', { body: 'Which?', options, askedOf: 'grace' })).body
      const relay = () => call('POST', `/api/issues/1/questions/${id}/relay`, { option: 0 })
      const withdraw = () => call('DELETE', `/api/issues/1/questions/${id}`)
      const pauses = [pauseAt(/^\s*UPDATE questions SET answer_event_id/), pauseAt(/^UPDATE questions SET withdrawn_at/)]
      const late = [relay(), withdraw()]
      await Promise.all(pauses.map((pause) => pause.reached))
      expect((await (winner === 'relay' ? relay() : withdraw())).status).toBe(200)
      const comments = (await activity(1)).length
      for (const pause of pauses) pause.release()
      // A second withdrawal answers like the first, as it did.
      expect((await Promise.all(late)).map((answer) => answer.status)).toEqual([409, winner === 'relay' ? 409 : 200])
      expect((await activity(1)).length).toBe(comments)
      const [question] = await rows(
        'SELECT answer_event_id IS NOT NULL AS answered, withdrawn_at IS NOT NULL AS withdrawn FROM questions WHERE comment_id = ?',
        id,
      )
      expect(question).toEqual(winner === 'relay' ? { answered: 1, withdrawn: 0 } : { answered: 0, withdrawn: 1 })
    }
  })

  test('deleting an account withdraws the open questions asked of it, and leaves answered ones', async () => {
    await newIssue()
    const open = await ask()
    const answered = await ask()
    await answer(answered.id, { option: 0 })
    expect((await call('DELETE', '/api/members/grace')).status).toBe(204)
    const all = (await call('GET', '/api/questions?all')).body as { id: number; withdrawnBy: string | null }[]
    expect(all.map(({ id, withdrawnBy }) => ({ id, withdrawnBy }))).toEqual([
      { id: answered.id, withdrawnBy: null },
      { id: open.id, withdrawnBy: 'ada' },
    ])
  })
})

test('GET /api/questions: open ones by default, newest first, by issue, asked of me or asked by me', async () => {
  await newIssue()
  await newIssue()
  const ofGrace = await ask()
  const ofAda = await ask({ askedOf: 'ada' }, 'alan')
  const answered = await ask()
  await answer(answered.id, { option: 0 })
  const onTwo = (await call('POST', '/api/issues/2/questions', { body: 'Two?', options, askedOf: 'grace' })).body as { id: number }
  await comment(1, 'Not a question')

  const ids = async (query: string, as = 'ada') =>
    ((await call('GET', `/api/questions${query}`, undefined, { as })).body as { id: number }[]).map((q) => q.id)
  expect(await ids('')).toEqual([onTwo.id, ofAda.id, ofGrace.id])
  expect(await ids('?all')).toEqual([onTwo.id, answered.id, ofAda.id, ofGrace.id])
  expect(await ids('?issue=2')).toEqual([onTwo.id])
  expect(await ids('?askedOf=me')).toEqual([ofAda.id])
  expect(await ids('?askedBy=me')).toEqual([onTwo.id, ofGrace.id])
  expect(await ids('?askedOf=me', 'grace')).toEqual([onTwo.id, ofGrace.id])
})
