// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { LabelDialog } from './label-list'

const createLabel = vi.hoisted(() => vi.fn())
vi.mock('@/data/issues', () => ({ createLabel, useLabels: () => [] }))
vi.mock('./options', () => ({ labelColorOptions: [{ value: 'gray', label: 'Gray' }] }))
afterEach(cleanup)

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name', hidden: true })
const type = (value: string) => fireEvent.change(field(), { target: { value } })

test('a refused name says why by the field, until the name changes', async () => {
  createLabel.mockRejectedValue(new Error('Bug is taken'))
  render(<LabelDialog open onOpenChange={() => {}} />)
  type('Bug')
  await act(async () => fireEvent.submit(field().form!))
  expect(screen.getByRole('alert', { hidden: true }).textContent).toBe('Bug is taken')
  expect(document.getElementById(field().getAttribute('aria-describedby')!)?.textContent).toBe('Bug is taken')
  type('Bugs')
  expect(screen.queryByRole('alert', { hidden: true })).toBeNull()
  expect(field().getAttribute('aria-invalid')).toBeNull()
})

test('a label name takes 40 emoji, as the Worker does, and no more', () => {
  render(<LabelDialog open onOpenChange={() => {}} />)
  type('🎉'.repeat(41))
  expect(field().value).toBe('🎉'.repeat(40))
})
