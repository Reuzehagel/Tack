// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Combobox, { MultiCombobox } from './combobox'

afterEach(cleanup)

const items = [
  { value: 'low', label: 'Low', shortcut: '1' },
  { value: 'high', label: 'High', shortcut: '2' },
]
const search = (name: string) => screen.getByRole<HTMLInputElement>('combobox', { name, hidden: true })

test('one key picks an option and closes the list, but only while the search is empty', () => {
  const pick = vi.fn()
  render(<Combobox variant="icon" label="Priority" items={items} value="low" onValueChange={pick} />)
  const trigger = screen.getByRole('button', { name: 'Priority: Low' })
  fireEvent.click(trigger)
  expect(search('Search priority').placeholder).toBe('Change priority to…')
  fireEvent.change(search('Search priority'), { target: { value: 'h' } })
  fireEvent.keyDown(search('Search priority'), { key: '2' })
  expect(pick).not.toHaveBeenCalled()
  fireEvent.change(search('Search priority'), { target: { value: '' } })
  fireEvent.keyDown(search('Search priority'), { key: '2' })
  expect(pick.mock.calls).toEqual([['high']])
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
})

test('a search with no match offers to create it, else says so; keys never pick in a list of several', () => {
  const change = vi.fn()
  const { rerender } = render(
    <MultiCombobox label="Labels" items={items} value={[]} onValueChange={change} onCreate={() => {}} defaultOpen>
      Add label
    </MultiCombobox>,
  )
  fireEvent.keyDown(search('Search labels'), { key: '2' })
  expect(change).not.toHaveBeenCalled()
  fireEvent.change(search('Search labels'), { target: { value: 'New' } })
  expect(screen.getByText('Create “New”')).toBeTruthy()
  expect(screen.queryByText('No results')).toBeNull()
  rerender(
    <MultiCombobox label="Labels" items={items} value={[]} onValueChange={change} defaultOpen>
      Add label
    </MultiCombobox>,
  )
  expect(screen.queryByText('Create “New”')).toBeNull()
  expect(screen.getByText('No results')).toBeTruthy()
})

test('a shortcut key picks while focus is on an option, where a screen reader click puts it', () => {
  const pick = vi.fn()
  render(<Combobox variant="icon" label="Priority" items={items} value="low" onValueChange={pick} />)
  fireEvent.click(screen.getByRole('button', { name: 'Priority: Low' }))
  fireEvent.keyDown(screen.getByRole('option', { name: /Low/, hidden: true }), { key: '2' })
  expect(pick.mock.calls).toEqual([['high']])
})

test.each([
  ['feat', 'Feature'],
  ['bu', 'Debug'],
  ['bug', 'Bug'],
])('Enter after typing "%s" picks %s: the first match, or the option whose whole label was typed', async (typed, picked) => {
  const labels = ['Debug', 'Bug', 'Feature'].map((label) => ({ value: label, label }))
  const change = vi.fn()
  const create = vi.fn()
  render(
    <MultiCombobox label="Labels" items={labels} value={[]} onValueChange={change} onCreate={create} defaultOpen>
      Add label
    </MultiCombobox>,
  )
  fireEvent.change(search('Search labels'), { target: { value: typed } })
  // The highlight follows the filtered list a microtask later; waiting longer lets jsdom drop focus and close the list.
  await Promise.resolve()
  fireEvent.keyDown(search('Search labels'), { key: 'Enter' })
  expect(change.mock.calls).toEqual([[[picked]]])
  expect(create).not.toHaveBeenCalled()
})

test('the button is named by its value as well as its label', () => {
  const { rerender } = render(<Combobox label="Priority" items={items} value="low" />)
  expect(screen.getByRole('button', { name: 'Priority: Low' })).toBeTruthy()
  rerender(<Combobox label="Priority" items={items} placeholder="None yet" />)
  expect(screen.getByRole('button', { name: 'Priority: None yet' })).toBeTruthy()
})
