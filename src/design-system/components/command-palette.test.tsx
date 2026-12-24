// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import CommandPalette from './command-palette'

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(cleanup)

const picked = vi.fn()
const pages = {
  status: {
    title: 'Change status',
    groups: [
      {
        label: 'Change status',
        items: [
          { value: 'todo', label: 'Todo', digit: '1', onSelect: () => picked('todo') },
          { value: 'done', label: 'Done', digit: '2', checked: true, onSelect: () => picked('done') },
        ],
      },
    ],
  },
}
const groups = [
  {
    label: 'This issue',
    items: [
      { value: 'status', label: 'Change status', page: 'status' },
      { value: 'set-todo', label: 'Change status to Todo', onSearch: true, onSelect: () => picked('set-todo') },
    ],
  },
]

function Palette({ start }: { start: string[] }) {
  const [open, setOpen] = useState<string[] | null>(start)
  return (
    <>
      <p id="open">{JSON.stringify(open)}</p>
      <CommandPalette open={open} onOpenChange={setOpen} groups={groups} pages={pages} />
    </>
  )
}
const options = () =>
  screen
    .getAllByRole('option', { hidden: true })
    .filter((option) => !option.closest('[hidden]'))
    .map((option) => option.textContent)
const highlighted = () => document.querySelector('[role=option][data-highlighted]')?.textContent
const field = () => screen.getByRole('combobox', { hidden: true })
const press = (key: string) => act(async () => void fireEvent.keyDown(field(), { key }))
const open = () => document.getElementById('open')!.textContent

test('a step opens on what’s chosen now, and its keys pick from it', async () => {
  render(<Palette start={[]} />)
  expect(options()).toEqual(['Change status'])
  await press('Enter')
  expect(open()).toBe('["status"]')
  expect(highlighted()).toContain('Done')
  await press('1')
  expect(picked).toHaveBeenLastCalledWith('todo')
  expect(open()).toBe('null')
})

test('Escape goes back from a step opened here, and closes one opened by its key', async () => {
  render(<Palette start={[]} />)
  await press('Enter')
  await press('Escape')
  expect(open()).toBe('[]')
  cleanup()
  render(<Palette start={['status']} />)
  await press('Escape')
  expect(open()).toBe('null')
})

test('a step’s values are found from the first page, once something is typed', async () => {
  render(<Palette start={[]} />)
  await act(async () => void fireEvent.input(field(), { target: { value: 'todo' } }))
  expect(options()).toEqual(['Change status to Todo'])
  await press('Enter')
  expect(picked).toHaveBeenLastCalledWith('set-todo')
})
