import { expect, test } from 'vitest'
import { topicsOf } from './topics'

test('a write tells the tabs what it changed', () => {
  expect(topicsOf('/api/issues/12/comments/3')).toEqual([12])
  expect(topicsOf('/api/issues/12')).toEqual([12])
  expect(topicsOf('/api/issues/12/relations/3')).toEqual([12, 3])
  expect(topicsOf('/api/issues')).toEqual(['issues'])
  expect(topicsOf('/api/labels/bug')).toEqual(['issues'])
  expect(topicsOf('/api/account')).toEqual(['issues'])
  expect(topicsOf('/api/documents/4')).toEqual(['documents'])
  expect(topicsOf('/api/inbox/archived/12')).toEqual(['inbox'])
  expect(topicsOf('/api/import/linear')).toEqual(['issues', 'documents'])
  for (const path of ['/api/login', '/api/uploads', '/api/account/password', '/api/invites', '/api/issuesx']) expect(topicsOf(path)).toEqual([])
})
