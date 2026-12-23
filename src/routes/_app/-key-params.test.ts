import { expect, test } from 'vitest'
import { lowercaseKey } from './-key-params'

test('a key in capitals turns lowercase, and the rest of the address stays', () => {
  expect(lowercaseKey('/projects/TCK')).toBe('/projects/tck')
  expect(lowercaseKey('/issues/Tck-1?From=Mail#Comment-4')).toBe('/issues/tck-1?From=Mail#Comment-4')
  expect(lowercaseKey('/inbox/TCK-1')).toBe('/inbox/tck-1')
})

test('an address with no key, or something that can’t be one, stays as it is', () => {
  for (const href of ['/projects/tck', '/issues?q=TCK', '/join/AbC', '/projects/%C3%89', '/projects/TCK%20A']) expect(lowercaseKey(href)).toBe(href)
})
