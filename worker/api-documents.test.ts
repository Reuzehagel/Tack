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

  test('DELETE /api/documents/:id deletes it and unlinks it from every issue', async () => {
    await call('POST', '/api/documents', { title: 'Spec' })
    await newIssue({ documents: [1] })
    expect((await call('DELETE', '/api/documents/1')).status).toBe(204)
    expect((await call('GET', '/api/issues')).body.issues[0].documents).toEqual([])
    expect((await call('DELETE', '/api/documents/1')).status).toBe(404)
  })
})
