// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { MultiCombobox } from './components/combobox'
import { HoverCard, HoverCardContent, HoverCardTrigger } from './components/hover-card'
import { Menu, MenuContent, MenuItem, MenuTrigger } from './components/menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './components/popover'
import Select from './components/select'
import { Tooltip, TooltipContent, TooltipTrigger } from './components/tooltip'
import { useKeySequences, useShortcut } from './shortcuts'

const press = (key: string) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

afterEach(() => {
  cleanup()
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

const menu = (
  <Menu open>
    <MenuTrigger>Actions</MenuTrigger>
    <MenuContent>
      <MenuItem>Edit</MenuItem>
    </MenuContent>
  </Menu>
)
const popover = (
  <Popover open>
    <PopoverTrigger>Due date</PopoverTrigger>
    <PopoverContent>
      <PopoverTitle>Due date</PopoverTitle>
    </PopoverContent>
  </Popover>
)
const combobox = (
  <MultiCombobox label="Labels" items={[]} value={[]} onValueChange={() => {}} defaultOpen>
    Labels
  </MultiCombobox>
)
const tooltip = (
  <Tooltip open>
    <TooltipTrigger>Next</TooltipTrigger>
    <TooltipContent>Next issue</TooltipContent>
  </Tooltip>
)
const hoverCard = (
  <HoverCard open>
    <HoverCardTrigger href="/">Blocked</HoverCardTrigger>
    <HoverCardContent>TCK-1</HoverCardContent>
  </HoverCard>
)

// Presses J and G I on the page with `popup` on it, and says how many of the two ran.
function ran(popup: ReactNode, open: (view: ReturnType<typeof render>) => void = () => {}) {
  const run = vi.fn()
  function Page() {
    useShortcut('j', run)
    useKeySequences({ 'g i': run })
    return popup
  }
  open(render(<Page />))
  press('j')
  press('g')
  press('i')
  return run.mock.calls.length
}

test('page shortcuts wait while a menu, picker or popover is open', () => {
  expect(ran(menu)).toBe(0)
  cleanup()
  expect(ran(popover)).toBe(0)
  cleanup()
  expect(ran(combobox)).toBe(0)
  cleanup()
  const select = <Select label="Status" items={[{ value: 'todo', label: 'Todo' }]} value="todo" />
  expect(ran(select, (view) => fireEvent.click(view.getByRole('combobox', { name: 'Status' })))).toBe(0)
})

test('page shortcuts run under a tooltip or a hover card, and with a popup closed', () => {
  expect(ran(tooltip)).toBe(2)
  cleanup()
  expect(ran(hoverCard)).toBe(2)
  cleanup()
  expect(ran(<Select label="Status" items={[{ value: 'todo', label: 'Todo' }]} value="todo" />)).toBe(2)
})
