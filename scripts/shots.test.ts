import { expect, test, vi } from 'vitest'
import { oddOnes } from './align.ts'
import { routeOf } from './dev-port.ts'
import { describe, keyPress, MissingControl, shootAll } from './shots.ts'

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

test('a key press carries its modifiers and what it types', () => {
  expect(keyPress('Control+k')).toEqual({ key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2, text: undefined })
  expect(keyPress('Shift+Tab')).toEqual({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8, text: undefined })
  expect(keyPress('Shift+c')).toMatchObject({ key: 'C', code: 'KeyC', text: 'C' })
  expect(keyPress('Enter').text).toBe('\r')
  expect(keyPress('End').windowsVirtualKeyCode).toBe(35)
  expect(keyPress('+')).toMatchObject({ key: '+', text: '+' })
})

test('an unknown key or modifier is refused, not silently ignored', () => {
  expect(() => keyPress('Return')).toThrow('No key "Return"')
  expect(() => keyPress('Ctrl+k')).toThrow('No key "Ctrl+k"')
})

test('a width that hides a control is skipped, and the other is still shot', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const shot: string[] = []
  await shootAll(async (width, theme) => {
    if (width === 1280) throw new MissingControl('no "Open navigation"')
    shot.push(`${width}-${theme}`)
  })
  expect(shot).toEqual(['390-light', '390-dark'])
  expect(log.mock.calls).toEqual([['Skipped 1280 wide: no "Open navigation"']])
  log.mockRestore()
})

test('a control missing at every width, or in one theme only, fails, as does any other error', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const missing = new MissingControl('no "Hihg"')
  await expect(shootAll(() => Promise.reject(missing))).rejects.toBe(missing)
  await expect(shootAll((_, theme) => (theme === 'dark' ? Promise.reject(missing) : Promise.resolve()))).rejects.toBe(missing)
  const other = new Error('the browser went away')
  await expect(shootAll((width) => (width === 1280 ? Promise.reject(other) : Promise.resolve()))).rejects.toBe(other)
  log.mockRestore()
})
