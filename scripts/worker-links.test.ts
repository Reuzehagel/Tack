import { expect, test } from 'vitest'
import { linksLine } from './worker-links.ts'

test('names the keys the Worker would link, leaving out git comment lines and paths', () => {
  expect(linksLine('Fix the redirect (TCK-4)\n\nAlso touches tck-12 and WEB-3.\n# TCK-9 is only help text\n', ['TCK'])).toBe('links: TCK-4, TCK-12')
  expect(linksLine('See docs/tck-5 for it', ['TCK'])).toBe('links: no issues')
  expect(linksLine('Tidy up (TCK-7)', ['TCK'], 'tck-7-tidy')).toBe('links: TCK-7')
  expect(linksLine('Tidy up (TCK-31)', ['TCK'], 'tck-27-tidy')).toBe(
    "links: TCK-31, TCK-27\nlinks: the branch tck-27-tidy moves TCK-27, which the message doesn't name",
  )
})
