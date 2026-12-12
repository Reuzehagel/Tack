import { expect, test } from 'vitest'
import { parseNewLabel } from './issue-input'

test('a new label needs a name; its color is optional but must be known', () => {
  expect(parseNewLabel({ name: ' Docs ' })).toEqual({ ok: true, value: { name: 'Docs', color: undefined } })
  expect(parseNewLabel({ name: 'Docs', color: 'pink' })).toMatchObject({ ok: false })
  expect(parseNewLabel({ name: '  ' })).toMatchObject({ ok: false })
})
