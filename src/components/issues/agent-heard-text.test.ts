import { expect, test } from 'vitest'
import { heardText } from './agent-heard-text'

test('active within 15 minutes, then quiet for the largest whole unit; nothing without a time', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z')
  const ago = (minutes: number) => heardText(new Date(now - minutes * 60_000).toISOString(), now)
  expect(heardText(null, now)).toBeNull()
  expect(ago(0)).toEqual({ quiet: false, text: 'active just now' })
  expect(ago(14)).toEqual({ quiet: false, text: 'active 14m ago' })
  expect(ago(15)).toEqual({ quiet: true, text: 'quiet for 15m' })
  expect(ago(90)).toEqual({ quiet: true, text: 'quiet for 1h' })
  expect(ago(60 * 50)).toEqual({ quiet: true, text: 'quiet for 2d' })
})
