import { expect, test } from 'vitest'
import { edgeStep } from './edge-scroll'

test('no scrolling outside the 48px band', () => {
  expect(edgeStep(500, 0, 1000, 16)).toBe(0)
  expect(edgeStep(48, 0, 1000, 16)).toBe(0)
  expect(edgeStep(952, 0, 1000, 16)).toBe(0)
})

test('speed grows toward the edge and holds past it', () => {
  const steps = [953, 970, 990, 1000, 1100].map((at) => edgeStep(at, 0, 1000, 16))
  expect(steps[0]).toBe(1)
  expect(steps[1]! < steps[2]! && steps[2]! < steps[3]!).toBe(true)
  expect(steps[3]).toBe(steps[4])
  expect(edgeStep(0, 0, 1000, 16)).toBe(-steps[3]!)
})

test('scales with frame time, and a small scroller gets a quarter of its size as its band', () => {
  expect(edgeStep(1000, 0, 1000, 32)).toBe(2 * edgeStep(1000, 0, 1000, 16))
  expect(edgeStep(70, 0, 100, 16)).toBe(0)
  expect(edgeStep(80, 0, 100, 16)).toBeGreaterThan(0)
})
