// Documents, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, newIssue } from './api-harness'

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
