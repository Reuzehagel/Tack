// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { uploading } from '../uploading'
import Textarea from './textarea'

vi.mock('./toast', () => ({ toast: () => {} }))
afterEach(cleanup)

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox')

function Field({ upload, start = '' }: { upload: (file: File) => Promise<string>; start?: string }) {
  const [value, setValue] = useState(start)
  return <Textarea aria-label="Comment" value={value} onValueChange={setValue} uploadImage={upload} />
}

// Uploads that end when the test says so, in any order.
function uploads() {
  const ends: ((url: string) => void)[] = []
  return {
    upload: () => new Promise<string>((resolve) => ends.push(resolve)),
    end: (index: number, url: string) => act(async () => ends[index]!(url)),
  }
}

const image = (name: string) => new File(['x'], name, { type: 'image/png' })
function paste(files: File[], plain = '') {
  const event = createEvent.paste(field(), { clipboardData: { files, getData: () => plain } })
  fireEvent(field(), event)
  return event.defaultPrevented
}

test('two images with one name each take their own place, whatever is in the name', async () => {
  const { upload, end } = uploads()
  render(<Field upload={upload} />)
  paste([image('$&.png'), image('$&.png')])
  await end(1, '/second')
  expect(uploading(field().value)).toBe(true)
  await end(0, '/first')
  expect(field().value).toBe('![$&](/first)\n![$&](/second)')
  expect(uploading(field().value)).toBe(false)
})

test('an image that finishes after the field left the page is in the draft when it’s shown again', async () => {
  const { upload, end } = uploads()
  const { unmount } = render(<Field upload={upload} />)
  paste([image('shot.png')])
  const draft = field().value
  unmount()
  await end(0, '/shot')
  render(<Field upload={upload} start={draft} />)
  expect(field().value).toBe('![shot](/shot)')
})

test('text copied with a picture of it pastes as text; an image file with its own name as text is an image', () => {
  render(<Field upload={() => new Promise(() => {})} />)
  expect(paste([image('image.png')], 'A1\tB1')).toBe(false)
  expect(field().value).toBe('')
  expect(paste([image('photo.png')], 'photo.png')).toBe(true)
  expect(field().value).toContain('Uploading photo')
})
