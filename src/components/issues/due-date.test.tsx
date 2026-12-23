// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DueDatePicker } from './due-date'

afterEach(cleanup)

test.each([
  ['a two-digit year saves as this century', '0026-02-28', ['2026-02-28']],
  ['a half-typed year saves nothing', '0202-02-28', []],
])('%s', (_, typed, saved) => {
  const change = vi.fn()
  render(<DueDatePicker value={null} onChange={change} variant="ghost" />)
  fireEvent.click(screen.getByRole('button', { name: 'Due date' }))
  const field = screen.getByLabelText('Due date', { selector: 'input' })
  fireEvent.input(field, { target: { value: typed } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(change.mock.calls.flat()).toEqual(saved)
})
