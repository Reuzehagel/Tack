import { expect, test } from 'vitest'
import { parseAccountPatch } from '../../worker/account-input'
import { parseDocumentPatch } from '../../worker/document-input'
import { parseComment, parseIssuePatch, parseNewLabel, parseNewProject } from '../../worker/issue-input'
import { inPlainWords, plainWords } from './plain-words'

// Each from the Worker's own check, so a message reworded there fails here instead of reaching the screen.
const shown = (parsed: { ok: true } | { ok: false; error: string }) => (parsed.ok ? 'accepted' : plainWords(parsed.error))

test('what the Worker refuses reads as an instruction, with no field names', () => {
  expect(shown(parseComment({ body: 'x'.repeat(10_001) }))).toBe('Shorten the text to 10,000 characters or fewer.')
  expect(shown(parseIssuePatch({ description: 'x'.repeat(10_001) }))).toBe('Shorten the description to 10,000 characters or fewer.')
  expect(shown(parseIssuePatch({ title: ' ' }))).toBe('The title can’t be empty.')
  expect(shown(parseIssuePatch({ labels: Array.from({ length: 21 }, (_, n) => `label ${n}`) }))).toBe(
    'An issue holds up to 20 labels. Take one off first.',
  )
  expect(shown(parseIssuePatch({ documents: Array.from({ length: 21 }, (_, n) => n + 1) }))).toBe(
    'An issue holds up to 20 documents. Take one off first.',
  )
  expect(shown(parseDocumentPatch({ content: 'x'.repeat(100_001) }))).toBe('Shorten the document to 100,000 characters or fewer.')
  expect(shown(parseNewLabel({ name: 'x'.repeat(41) }))).toBe('Use a name of 1 to 40 characters.')
  expect(shown(parseNewProject({ name: 'Web', key: '1' }))).toBe('Use a key of 2 to 5 letters or digits, starting with a letter.')
  expect(shown(parseAccountPatch({ name: 'x'.repeat(81) }))).toBe('Shorten the name to 80 characters or fewer.')
  expect(plainWords('repo must be a GitHub repository, like owner/name')).toBe('Enter the repository as owner/name, like utilo/tack.')
})

test('what an agent reads as missing, a person reads as deleted, and the last project says what to do (TCK-214)', () => {
  expect(plainWords('No such document')).toBe('This document was deleted.')
  expect(plainWords('No such comment of yours')).toBe('This comment was deleted.')
  expect(plainWords("The last open project can't be archived")).toBe('This is the only open project. Create another one first.')
  expect(plainWords('No such pull request')).toBe('No such pull request')
})

test('every other message stays as it is', () => {
  for (const message of ['WEB is taken', 'edit.new must be at most 10000 characters', 'color must be at most 3 characters']) {
    expect(plainWords(message)).toBe(message)
  }
})

test('a refused request keeps its error, reworded', async () => {
  const refused = new Error('body must be at most 10000 characters')
  await expect(Promise.reject(refused).catch(inPlainWords)).rejects.toBe(refused)
  expect(refused.message).toBe('Shorten the text to 10,000 characters or fewer.')
})
