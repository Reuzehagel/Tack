// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import Markdown from './markdown'

afterEach(cleanup)

const upload = (n: number) => `/api/uploads/00000000-0000-4000-8000-00000000000${n}`
const shown = () => screen.getByRole('dialog', { hidden: true }).querySelector('img')?.getAttribute('src')

test("steps through the text's uploaded images in order and stops at the ends", () => {
  // An image from elsewhere is a link, not one of the steps.
  render(<Markdown>{`![one](${upload(1)}) ![away](https://example.com/x.png)\n\n- ![two](${upload(2)})\n\n> ![three](${upload(3)})`}</Markdown>)
  fireEvent.click(screen.getByRole('button', { name: 'Open two' }))
  expect(shown()).toBe(upload(2))
  expect(screen.getByText('two, 2 of 3')).toBeTruthy()

  const dialog = screen.getByRole('dialog', { hidden: true })
  fireEvent.keyDown(dialog, { key: 'ArrowRight' })
  expect(shown()).toBe(upload(3))
  fireEvent.keyDown(dialog, { key: 'ArrowRight' })
  expect(shown()).toBe(upload(3))
  expect(screen.getByRole('button', { name: 'Next image', hidden: true }).getAttribute('aria-disabled')).toBe('true')

  fireEvent.click(screen.getByRole('button', { name: 'Previous image', hidden: true }))
  fireEvent.keyDown(dialog, { key: 'ArrowLeft' })
  fireEvent.keyDown(dialog, { key: 'ArrowLeft' })
  expect(shown()).toBe(upload(1))
  expect(screen.getByText('1 / 3')).toBeTruthy()

  // Opened again, it starts at the image clicked, not where the last look stopped.
  fireEvent.keyDown(dialog, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: 'Open two' }))
  expect(shown()).toBe(upload(2))
})

test('one image shows no steps', () => {
  render(<Markdown>{`![solo](${upload(1)})`}</Markdown>)
  fireEvent.click(screen.getByRole('button', { name: 'Open solo' }))
  expect(screen.getByRole('dialog', { hidden: true }).querySelector('img')?.getAttribute('alt')).toBe('solo')
  expect(screen.queryByRole('button', { name: 'Next image', hidden: true })).toBeNull()
})

test('a click on the image or the dock keeps it open; a click on the page around it closes it', () => {
  render(<Markdown>{`![solo](${upload(1)})`}</Markdown>)
  const trigger = screen.getByRole('button', { name: 'Open solo' })
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog', { hidden: true })
  fireEvent.click(dialog.querySelector('img')!)
  fireEvent.click(screen.getByText('solo'))
  expect(trigger.hasAttribute('data-open')).toBe(true)
  fireEvent.click(dialog)
  expect(trigger.hasAttribute('data-open')).toBe(false)
})
