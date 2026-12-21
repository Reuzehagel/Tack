import { generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { appJwt, manifest, pkcs8 } from './github-app'

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>

describe('GitHub App sign-in', () => {
  // GitHub hands out PKCS#1 keys; at 2048 and 4096 bits the key's DER length takes two length bytes (0x82).
  test.each([2048, 4096])('a %i-bit PKCS#1 key signs a JWT its public key verifies', async (bits) => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: bits })
    const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
    expect(pem).toContain('BEGIN RSA PRIVATE KEY')
    expect(Buffer.from(pkcs8(pem)).equals(privateKey.export({ type: 'pkcs8', format: 'der' }))).toBe(true)

    const now = Date.UTC(2026, 11, 14)
    const jwt = await appJwt({ clientId: 'Iv1.abc', privateKey: pem }, now)
    const [header, payload, signature] = jwt.split('.')
    expect(decode(header!)).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(decode(payload!)).toEqual({ iat: now / 1000 - 60, exp: now / 1000 + 540, iss: 'Iv1.abc' })
    expect(verify('sha256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature!, 'base64url'))).toBe(true)
  })

  test('a PKCS#8 key passes through as it is', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    expect(Buffer.from(pkcs8(pem)).equals(privateKey.export({ type: 'pkcs8', format: 'der' }))).toBe(true)
  })

  test("the manifest points GitHub back at this Tack's address and writes only what merging takes", () => {
    const made = manifest('https://tack.example.com')
    expect(made).toMatchObject({
      url: 'https://tack.example.com',
      hook_attributes: { url: 'https://tack.example.com/api/github/webhook' },
      redirect_url: 'https://tack.example.com/api/github/app/created',
      setup_url: 'https://tack.example.com/api/github/installed',
      callback_urls: ['https://tack.example.com/api/github/user/callback'],
      public: false,
    })
    expect(made.default_permissions).toEqual({ metadata: 'read', contents: 'write', pull_requests: 'write', checks: 'read', statuses: 'read' })
    // GitHub's limit on an app's name.
    expect(manifest('https://a-long-name-for-a-company-tracker.example.com').name).toHaveLength(34)
  })
})
