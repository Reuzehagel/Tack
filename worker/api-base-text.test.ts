// Saves that say which text they started from, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, newIssue, pauseAt } from './api-harness'
import { textVersion } from './text-version'

describe.each([
  ['issue', '/api/issues/1', 'description', /^UPDATE issues SET description/, () => newIssue({ title: 'v1', description: 'v1\n' })],
  [
    'document',
    '/api/documents/1',
    'content',
    /^UPDATE documents SET content/,
    () => call('POST', '/api/documents', { title: 'v1', content: 'v1\n' }),
  ],
] as const)('a save of an %s that says which text it started from (TCK-299)', (_, path, body, update, create) => {
  const save = (field: string, text: string, from?: string) =>
    call('PATCH', path, { [field]: text }, { base: from === undefined ? '' : `${field} ${textVersion(from)}` })
  const read = async () => (await call('GET', path)).body

  test('is refused with the stored text once that changed', async () => {
    await create()
    for (const field of ['title', body]) {
      expect((await save(field, 'v2', 'v1')).status).toBe(200)
      expect(await save(field, 'mine', 'v1')).toMatchObject({ status: 409, body: { current: 'v2' } })
      expect((await read())[field]).toBe('v2')
      expect((await save(field, 'mine', 'v2')).status).toBe(200)
      // Sent again, as when the answer got lost.
      expect((await save(field, 'mine', 'v2')).status).toBe(200)
    }
  })

  test('is refused when the change lands after the check', async () => {
    await create()
    const pause = pauseAt(update)
    const mine = save(body, 'mine', 'v1')
    await pause.reached
    await save(body, 'theirs')
    pause.release()
    expect(await mine).toMatchObject({ status: 409, body: { current: 'theirs' } })
    expect((await read())[body]).toBe('theirs')
  })

  test('goes through after another field changed, and always without saying it', async () => {
    await create()
    await save('title', 'v2')
    expect((await save(body, 'mine', 'v1')).status).toBe(200)
    expect((await save(body, 'agent')).status).toBe(200)
  })

  test('must name a text it changes', async () => {
    await create()
    for (const base of ['title 2-x', `number ${textVersion('1')}`, body]) {
      expect((await call('PATCH', path, { [body]: 'x' }, { base })).status).toBe(400)
    }
    expect((await read())[body]).toBe('v1\n')
  })
})
