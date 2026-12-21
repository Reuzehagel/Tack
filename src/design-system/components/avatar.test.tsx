import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import Avatar from './avatar'

const background = (name: string) => /background:([^"]*)/.exec(renderToStaticMarkup(<Avatar name={name} />))?.[1]

test('a name always gets the same gradient, and different names different ones', () => {
  expect(background('Claude (NWG)')).toMatch(/^radial-gradient\(circle at \d+% \d+%, oklch\(\d+% /)
  expect(background('Claude (NWG)')).toBe(background('Claude (NWG)'))
  const names = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing', 'Katherine Johnson', 'Claude', 'Claude (NWG)']
  expect(new Set(names.map(background)).size).toBe(names.length)
})

test('shows no letters', () => {
  expect(renderToStaticMarkup(<Avatar name="Claude (NWG)" />)).not.toMatch(/>[^<]+</)
})
