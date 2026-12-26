// Documents, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, newIssue, rows } from './api-harness'
import { type Part, type SentPart, heldParts, mergeParts } from './issue-parts'

describe('documents', () => {
  test('POST /api/documents starts one by the signed-in user', async () => {
    const created = await call('POST', '/api/documents', { title: 'Spec', icon: 'map', color: 'blue' })
    expect(created).toMatchObject({ status: 201, body: { id: 1, title: 'Spec', icon: 'map', color: 'blue', authorId: 'ada', lastEditedBy: 'ada' } })
    expect((await call('POST', '/api/documents', { color: 'pink' })).status).toBe(400)
  })

  test('GET /api/documents lists them, last updated first', async () => {
    await call('POST', '/api/documents', { title: 'Old' })
    await call('POST', '/api/documents', { title: 'New' })
    await call('PATCH', '/api/documents/1', { content: 'Touched' })
    expect((await call('GET', '/api/documents')).body.map((document: { title: string }) => document.title)).toEqual(['Old', 'New'])
  })

  test('GET /api/documents with the parts a tab holds sends only the parts that changed', async () => {
    for (let id = 1; id <= 12; id++) await call('POST', '/api/documents', { title: `Document ${id}` })
    const load = async (held: Part<{ id: number }>[], as = 'ada') =>
      (await call('GET', '/api/documents', undefined, { as, parts: heldParts(held) })).body.parts as SentPart<{ id: number }>[]
    // What MCP and every caller without the header gets.
    const list = async () => (await call('GET', '/api/documents')).body.toSorted((a: { id: number }, b: { id: number }) => a.id - b.id)
    const sent = (parts: SentPart<{ id: number }>[]) => parts.filter((part) => part.issues).map((part) => part.id)

    const first = mergeParts([], await load([]))
    expect(first.flatMap((part) => part.issues)).toEqual(await list())
    expect(sent(await load(first))).toEqual([])
    // Versions are of the documents, not of who asks.
    expect(sent(await load(first, 'grace'))).toEqual([])

    // Two edits in one millisecond leave the same updated_at.
    await call('PATCH', '/api/documents/12', { content: 'One' })
    await rows("UPDATE documents SET updated_at = '2026-12-21T10:00:00.000Z' WHERE id = 12")
    const second = mergeParts(first, await load(first))
    await rows("UPDATE documents SET content = 'Two' WHERE id = 12")
    const answer = await load(second)
    expect(sent(answer)).toEqual([1])
    const third = mergeParts(second, answer)
    expect(third.flatMap((part) => part.issues)).toEqual(await list())

    // One gone from a part, then a part gone.
    for (const id of [3, 10, 11, 12]) await call('DELETE', `/api/documents/${id}`)
    const last = mergeParts(third, await load(third))
    expect(last.map((part) => part.id)).toEqual([0])
    expect(last.flatMap((part) => part.issues)).toEqual(await list())
  })

  test('PATCH /api/documents/:id saves the fields given and who saved last', async () => {
    await call('POST', '/api/documents', { title: 'Spec', content: 'Draft' })
    const saved = await call('PATCH', '/api/documents/1', { title: 'Spec v2' }, { as: 'grace' })
    expect(saved.body).toMatchObject({ title: 'Spec v2', content: 'Draft', authorId: 'ada', lastEditedBy: 'grace' })
    expect((await call('PATCH', '/api/documents/9', { title: 'x' })).status).toBe(404)
  })

  test('PATCH /api/documents/:id edits one passage of what is saved, so edits sent together both survive', async () => {
    await call('POST', '/api/documents', { content: '# Plan\n\nStep one. Step two.' })
    const patch = (body: unknown) => call('PATCH', '/api/documents/1', body, { as: 'grace' })
    await Promise.all([patch({ edit: { old: 'one', new: '1' } }), patch({ edit: { old: 'two', new: '2' }, title: 'Plan' })])
    expect((await patch({ edit: { new: 'Done.' } })).body).toMatchObject({
      title: 'Plan',
      content: '# Plan\n\nStep 1. Step 2.\n\nDone.',
      lastEditedBy: 'grace',
    })
    expect(await patch({ edit: { old: 'Step', new: 'x' }, title: 'Nope' })).toMatchObject({
      status: 400,
      body: { error: 'edit.old occurs more than once; include more of the text around it' },
    })
    expect((await patch({ edit: { new: 'x'.repeat(100_000) } })).body.error).toBe('content must be at most 100000 characters')
    expect((await call('GET', '/api/documents/1')).body.title).toBe('Plan')
    expect((await call('PATCH', '/api/documents/9', { edit: { new: 'x' } })).status).toBe(404)
  })

  test('DELETE /api/documents/:id deletes it and unlinks it from every issue', async () => {
    await call('POST', '/api/documents', { title: 'Spec' })
    await newIssue({ documents: [1] })
    expect((await call('DELETE', '/api/documents/1')).status).toBe(204)
    expect((await call('GET', '/api/issues')).body.issues[0].documents).toEqual([])
    expect((await call('DELETE', '/api/documents/1')).status).toBe(404)
  })

  test('a title that starts with a NUL character is refused (TCK-226)', async () => {
    const error = "title can't start with a NUL character"
    expect(await call('POST', '/api/documents', { title: '\0x' })).toMatchObject({ status: 400, body: { error } })
    await call('POST', '/api/documents', { title: 'Spec' })
    expect(await call('PATCH', '/api/documents/1', { title: '\0x' })).toMatchObject({ status: 400, body: { error } })
  })
})
