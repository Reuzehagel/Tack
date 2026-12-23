import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8')

test('the Content-Security-Policy lets index.html’s inline script run, and no other', () => {
  const inline = [...read('index.html').matchAll(/<script>([^]*?)<\/script>/g)]
  expect(inline).toHaveLength(1)
  const hash = createHash('sha256').update(inline[0]![1]!).digest('base64')
  expect(read('public/_headers')).toContain(`script-src 'self' 'sha256-${hash}';`)
})
