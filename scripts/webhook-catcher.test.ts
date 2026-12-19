import { createHmac } from 'node:crypto'
import { expect, test } from 'vitest'
import { verdict } from './webhook-catcher.ts'

// As worker/agent-webhooks.ts signs: "sha256=" and the hex HMAC of "<timestamp>.<body>".
const body = '{"event":"mentioned"}'
const now = 1_800_000_000_000
const signed = (secret: string, timestamp: string) => ({
  'tack-timestamp': timestamp,
  'tack-signature': `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`,
})

test('says whether a delivery is signed with the secret, and fresh', () => {
  const headers = signed('whsec_a', '1800000000')
  expect(verdict('whsec_a', headers, body, now)).toBe('signature ok')
  expect(verdict('whsec_b', headers, body, now)).toBe('signature WRONG for this secret')
  expect(verdict('whsec_a', headers, `${body} `, now)).toBe('signature WRONG for this secret')
  expect(verdict('whsec_a', {}, body, now)).toBe('signature WRONG for this secret')
  expect(verdict('whsec_a', signed('whsec_a', '1799999000'), body, now)).toMatch(/^signature ok, but the timestamp is 1000 s off/)
  expect(verdict(undefined, headers, body, now)).toMatch(/^not checked/)
})
