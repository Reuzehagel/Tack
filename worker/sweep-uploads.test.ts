import { expect, test } from 'vitest'
import { referencedUploads } from './sweep-uploads'

test('referencedUploads finds every uploaded image in a text, and nothing else', () => {
  const a = '0b8c7c1e-6f5a-4c1e-9d2b-1a2b3c4d5e6f'
  const b = 'f0e1d2c3-b4a5-4968-8776-655443322110'
  const texts = [
    `![one](/api/uploads/${a}) and ![two](/api/uploads/${b})`,
    `![again](/api/uploads/${a})`,
    '![elsewhere](https://example.com/files/x.png) /api/uploads/short',
  ]
  expect(referencedUploads(texts)).toEqual(new Set([a, b]))
})
