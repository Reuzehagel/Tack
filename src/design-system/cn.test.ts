import { expect, test } from 'vitest'
import { cn } from './cn'

test('a later class wins for the same property', () => {
  expect(cn('p-1', 'p-0')).toBe('p-0')
  expect(cn('bg-panel', 'bg-raised')).toBe('bg-raised')
  expect(cn('duration-150', 'duration-250')).toBe('duration-250')
  expect(cn('ease-out', 'ease-spring')).toBe('ease-spring')
})

test("Tack's color names don't collide with the type scale", () => {
  expect(cn('text-sm', 'text-fg-muted')).toBe('text-sm text-fg-muted')
  expect(cn('text-fg', 'text-fg-muted')).toBe('text-fg-muted')
})

test('falsy entries are dropped', () => {
  expect(cn('flex', false, null, undefined, 'gap-2')).toBe('flex gap-2')
})
