// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useKeySequences } from './shortcuts'

const press = (key: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

afterEach(() => {
  vi.useRealTimers()
})

test('runs the action when the second key follows the first', () => {
  const goToIssues = vi.fn()
  renderHook(() => useKeySequences({ 'g i': goToIssues }))
  press('g')
  press('i')
  expect(goToIssues).toHaveBeenCalledOnce()
})

test('the second key alone does nothing', () => {
  const goToIssues = vi.fn()
  renderHook(() => useKeySequences({ 'g i': goToIssues }))
  press('i')
  expect(goToIssues).not.toHaveBeenCalled()
})

test('the sequence expires a second after the first key', () => {
  vi.useFakeTimers()
  const goToIssues = vi.fn()
  renderHook(() => useKeySequences({ 'g i': goToIssues }))
  press('g')
  vi.advanceTimersByTime(1100)
  press('i')
  expect(goToIssues).not.toHaveBeenCalled()
})

test('sequences sharing a first key each run their own action', () => {
  const goToIssues = vi.fn()
  const goToMine = vi.fn()
  renderHook(() => useKeySequences({ 'g i': goToIssues, 'g m': goToMine }))
  press('g')
  press('m')
  expect(goToMine).toHaveBeenCalledOnce()
  expect(goToIssues).not.toHaveBeenCalled()
})
