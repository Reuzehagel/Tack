import { expect, test } from 'vitest'
import { crlfFiles } from './check.ts'

test('names the tracked files whose copy on disk has CRLF, and only those', () => {
  const eol = [
    'i/lf    w/lf    attr/text=auto eol=lf 	db/schema.sql',
    'i/lf    w/crlf  attr/text=auto eol=lf 	worker/inbox.ts',
    'i/-text w/-text attr/text=auto eol=lf 	public/icon.png',
    'i/lf    w/crlf  attr/text=auto eol=lf 	docs/a file.md',
    '',
  ].join('\n')
  expect(crlfFiles(eol)).toEqual(['worker/inbox.ts', 'docs/a file.md'])
})
