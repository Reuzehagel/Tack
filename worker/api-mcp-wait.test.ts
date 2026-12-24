// The MCP tool wait (TCK-37): an agent blocks on Tack until something new reaches it, and a cursor carries it from one
// wait to the next.
import { describe, expect, test } from 'vitest'
import { call, comment, newIssue } from './api-harness'
import { connect } from './api-mcp-client'

const options = [
  { label: 'Approve', reason: 'Reads right' },
  { label: 'Change', reason: 'Something is off' },
]

// A cursor repeats what closed in its own millisecond, so nothing is ever lost (worker/routes/inbox.ts). Let the clock,
// which can move in steps of about 16 ms on Windows, pass that before taking a cursor that should come after it (TCK-319).
const clockMoves = () => new Promise((resolve) => setTimeout(resolve, 40))

describe('wait', () => {
  test('an answer that came after the question, even before the wait began, comes once', async () => {
    const tool = await connect()
    await newIssue()
    const asked = await tool('ask', { key: 'TCK-1', question: 'Approve?', options, askedOf: 'Grace' })
    await call('POST', `/api/issues/1/questions/${asked.id}/answer`, { option: 1 }, { as: 'grace' })

    const answered = await tool('wait', { key: 'TCK-1' })
    expect(answered.happened).toEqual([
      expect.objectContaining({ key: 'TCK-1', reason: 'reply', kind: 'comment', by: 'Grace Hopper', replyTo: asked.id, body: 'Change' }),
    ])
    expect(await tool('wait', { cursor: answered.cursor, seconds: 0 })).toEqual({ timedOut: true, cursor: expect.any(String) })
  })

  test('blocks until a mention arrives, then answers it', async () => {
    const tool = await connect()
    await newIssue()
    const { cursor } = await tool('wait', { seconds: 0 })
    const waiting = tool('wait', { cursor, seconds: 20 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    await comment(1, 'Over to you, @Claude')
    const woken = await waiting
    expect(woken.happened).toEqual([expect.objectContaining({ key: 'TCK-1', reason: 'mention', body: 'Over to you, @Claude', by: 'Ada Lovelace' })])
    expect(woken.cursor).not.toBe(cursor)
  })

  test('a change on an issue assigned to it; with key, only that issue', async () => {
    const tool = await connect()
    await newIssue({ title: 'One', assigneeId: 'claude' })
    await newIssue({ title: 'Two', assigneeId: 'claude' })
    // Never having acted, the agent's first wait answers both assignments.
    const assigned = await tool('wait', { seconds: 0 })
    expect(assigned.happened.map((item: { key: string; reason: string }) => [item.key, item.reason])).toEqual([
      ['TCK-1', 'assigned'],
      ['TCK-2', 'assigned'],
    ])

    await call('PATCH', '/api/issues/2', { status: 'in-review' })
    await comment(1, 'A note')
    const one = await tool('wait', { key: 'TCK-1', cursor: assigned.cursor, seconds: 0 })
    expect(one.happened).toEqual([expect.objectContaining({ key: 'TCK-1', reason: 'activity', kind: 'comment', body: 'A note' })])
    const all = await tool('wait', { cursor: assigned.cursor, seconds: 0 })
    expect(all.happened).toEqual([
      expect.objectContaining({ key: 'TCK-2', reason: 'activity', kind: 'status', from: 'todo', to: 'in-review' }),
      expect.objectContaining({ key: 'TCK-1', kind: 'comment' }),
    ])
    expect((await tool('wait', { cursor: all.cursor, seconds: 0 })).timedOut).toBe(true)
  })

  test('a question someone else withdraws comes; one the agent withdraws itself does not', async () => {
    const tool = await connect()
    await newIssue()
    const mine = await tool('ask', { key: 'TCK-1', question: 'Mine to drop?', options, askedOf: 'Grace' })
    const theirs = await tool('ask', { key: 'TCK-1', question: 'Still needed?', options, askedOf: 'Grace' })
    const { cursor } = await tool('wait', { key: 'TCK-1', seconds: 0 })
    expect((await call('DELETE', `/api/issues/1/questions/${mine.id}`, undefined, { as: 'claude' })).status).toBe(200)
    await call('DELETE', `/api/issues/1/questions/${theirs.id}`, undefined, { as: 'grace' })
    await clockMoves()
    const withdrawn = await tool('wait', { key: 'TCK-1', cursor, seconds: 0 })
    expect(withdrawn.happened).toEqual([
      { key: 'TCK-1', title: 'An issue', reason: 'withdrawn', question: theirs.id, by: 'Grace Hopper', at: expect.any(String) },
    ])
    expect((await tool('wait', { key: 'TCK-1', cursor: withdrawn.cursor, seconds: 0 })).timedOut).toBe(true)
  })

  test('an answer the agent records from chat with record_answer wakes a wait on the question (TCK-102)', async () => {
    const tool = await connect()
    await newIssue()
    const asked = await tool('ask', { key: 'TCK-1', question: 'Approve?', options, askedOf: 'Grace' })
    const { cursor } = await tool('wait', { key: 'TCK-1', seconds: 0 })
    expect(await tool('record_answer', { key: 'TCK-1', question: asked.id })).toEqual({ error: 'Give exactly one of option or words' })
    expect(await tool('record_answer', { key: 'TCK-1', question: asked.id, option: 'Maybe' })).toEqual({
      error: 'No option Maybe. Options: Approve, Change',
    })

    const recorded = await tool('record_answer', { key: 'TCK-1', question: asked.id, option: ' change ' })
    const answer = { option: 1, label: 'Change', body: 'Change', at: expect.any(String), relayedBy: 'Claude' }
    expect(recorded).toMatchObject({ id: asked.id, answer })
    await clockMoves()
    const woken = await tool('wait', { key: 'TCK-1', cursor, seconds: 0 })
    expect(woken.happened).toEqual([{ key: 'TCK-1', title: 'An issue', reason: 'answered', question: asked.id, answer }])
    expect((await tool('wait', { key: 'TCK-1', cursor: woken.cursor, seconds: 0 })).timedOut).toBe(true)
    expect(await tool('record_answer', { key: 'TCK-1', question: asked.id, words: 'Again' })).toEqual({ error: 'This question is answered' })
  })

  test('times out after the seconds given, and a cursor it never made is refused', async () => {
    const tool = await connect()
    const started = Date.now()
    const quiet = await tool('wait', { seconds: 1 })
    expect(quiet).toEqual({ timedOut: true, cursor: expect.stringMatching(/^\d+~/) })
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000)
    expect(await tool('wait', { cursor: 'nonsense', seconds: 0 })).toEqual({ error: 'Not a cursor that wait answered' })
  })
})
