// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { createProject } from '@/data/issues'
import ProjectDialog from './project-dialog'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {} }))
vi.mock('@/data/issues', () => ({ createProject: vi.fn(), updateProject: vi.fn() }))

beforeAll(() => {
  HTMLElement.prototype.showPopover ??= () => {}
  HTMLElement.prototype.hidePopover ??= () => {}
})
afterEach(cleanup)

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)

test('a letter typed in the middle of the key becomes a capital with the caret after it', () => {
  render(<ProjectDialog open onOpenChange={() => {}} />)
  const key = field('Key')
  fireEvent.input(key, { target: { value: 'WEB' } })
  fireEvent.input(key, { target: { value: 'WxEB', selectionStart: 2, selectionEnd: 2 } })
  expect([key.value, key.selectionStart]).toEqual(['WXEB', 2])
})

test('a taken key is said by the field, until it changes', async () => {
  vi.mocked(createProject).mockRejectedValue(new Error('WEB is taken'))
  render(<ProjectDialog open onOpenChange={() => {}} />)
  fireEvent.input(field('Name'), { target: { value: 'Website' } })
  // ui-sdk reports a typed value a tick later.
  await screen.findByDisplayValue('WEB')
  fireEvent.submit(field('Name').form!)
  expect((await screen.findByRole('alert', { hidden: true })).textContent).toBe('WEB is taken')
  expect(field('Key').getAttribute('aria-invalid')).toBe('true')
  fireEvent.input(field('Key'), { target: { value: 'SITE' } })
  expect(screen.queryByRole('alert', { hidden: true })).toBeNull()
})
