// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { announce, useAnnouncement } from './announce'

test('the same words twice are said twice: the region empties in between (TCK-273)', () => {
  vi.useFakeTimers()
  const said: string[] = []
  renderHook(() => said.push(useAnnouncement()))
  for (let i = 0; i < 2; i++) {
    act(() => announce('Comment posted'))
    act(() => vi.runAllTimers())
  }
  expect(said).toEqual(['', 'Comment posted', '', 'Comment posted'])
  vi.useRealTimers()
})
