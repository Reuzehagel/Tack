import { expect, test } from 'vitest'
import { mergeText } from './merge-text'

test('edits in different lines both stay', () => {
  expect(mergeText('a\n\nb\n\nc', 'a!\n\nb\n\nc', 'a\n\nb\n\nc!')).toBe('a!\n\nb\n\nc!')
  expect(mergeText('a\nb', 'A\nb', 'a\nB')).toBe('A\nB')
  expect(mergeText('a\n\nb\n\nc', 'a\n\nc', 'a\n\nb\n\nc\n\nd')).toBe('a\n\nc\n\nd')
})

test('additions at one spot both stay, the stored one first', () => {
  expect(mergeText('v1', 'v1\n\nmine', 'v1\n\ntheirs')).toBe('v1\n\ntheirs\n\nmine')
})

test('the same edit made twice counts once', () => {
  expect(mergeText('a\n\nb', 'a\n\nb\n\nx', 'a!\n\nb\n\nx')).toBe('a!\n\nb\n\nx')
})

test('one line changed two ways is for a person to settle', () => {
  expect(mergeText('a', 'mine', 'theirs')).toBeUndefined()
  // A line rewritten by one and deleted by the other.
  expect(mergeText('a\n\nb\n\nc', 'a\n\nB\n\nc', 'a\n\nc')).toBeUndefined()
})
