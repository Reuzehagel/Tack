import { expect, test } from 'vitest'
import { oddOnes } from './align.ts'
import { routeOf } from './dev-port.ts'
import { describe } from './shots.ts'

test('a match is described by tag, collapsed and shortened text, size and position', () => {
  const box = { x: 120.4, y: 300.6, width: 64, height: 23.5 }
  expect(describe({ tag: 'button', text: ' High\n ', ...box })).toBe('<button> "High" 64×24 at 120,301')
  expect(describe({ tag: 'span', text: 'x'.repeat(50), ...box })).toBe(`<span> "${'x'.repeat(40)}…" 64×24 at 120,301`)
})

test('a route keeps its leading slash, gains it when missing, and survives Git Bash rewriting it', () => {
  expect(routeOf('/issues/tck-1')).toBe('/issues/tck-1')
  expect(routeOf('//issues/tck-1')).toBe('/issues/tck-1')
  expect(routeOf('issues/tck-1')).toBe('/issues/tck-1')
  expect(routeOf('C:/Program Files/Git/issues/tck-1')).toBe('/issues/tck-1')
  expect(routeOf('C:\\Users\\Nick\\AppData\\Local\\Programs\\Git\\issues\\tck-1')).toBe('/issues/tck-1')
  expect(routeOf('C:/Program Files/Git/issues')).toBe('/issues')
  expect(routeOf('C:/Program Files/Git/')).toBe('/')
})

test('another drive path is refused', () => {
  expect(() => routeOf('C:/Users/Nick/file.txt')).toThrow('file path')
})

test('rows off the most common icon or text position are flagged', () => {
  const row = (name: string, iconX: number, textX: number, dy = 0) => ({ name, iconX, iconY: 10, textX, dy })
  const { common, odd } = oddOnes([row('a', 24, 44), row('b', 24, 44), row('c', 24.3, 44), row('d', 24, 48), row('e', 24, 44, 2)])
  expect(common).toEqual({ iconX: 24, textX: 44, dy: 0 })
  expect(odd.map((r) => r.name)).toEqual(['d', 'e'])
})
