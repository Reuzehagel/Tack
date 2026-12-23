// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import Meter from './meter'

afterEach(cleanup)

test('screen readers get its name, the percentage and what it counts, whether or not the detail shows', () => {
  const { rerender } = render(<Meter label="Website progress" value={40} detail="2 of 5 done" />)
  const meter = screen.getByRole('meter', { name: 'Website progress' })
  expect(meter.getAttribute('aria-valuenow')).toBe('40')
  expect(meter.getAttribute('aria-valuetext')).toBe('40%, 2 of 5 done')
  expect(meter.textContent).toBe('40%')
  rerender(<Meter label="Website progress" value={40} detail="2 of 5 done" showDetail />)
  expect(meter.textContent).toBe('40%2 of 5 done')
})
