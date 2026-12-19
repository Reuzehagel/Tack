import { expect, test } from 'vitest'

// Scratch: fails only on GitHub Actions, to see the check job go red (TCK-138). Never merge.
test('fails on CI', () => {
  expect(process.env.GITHUB_ACTIONS).toBeUndefined()
})
