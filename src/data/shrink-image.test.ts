import { expect, test } from 'vitest'
import { fitWithin, isPhoto } from './shrink-image'

test('fitWithin brings the long side down to 2560 and never enlarges', () => {
  expect(fitWithin(4032, 3024)).toEqual({ width: 2560, height: 1920 })
  expect(fitWithin(1170, 6000)).toEqual({ width: 499, height: 2560 })
  expect(fitWithin(1920, 1080)).toEqual({ width: 1920, height: 1080 })
  expect(fitWithin(9000, 2)).toEqual({ width: 2560, height: 1 })
})

test('isPhoto: opaque and over twice as large as PNG, else it stays PNG', () => {
  expect(isPhoto(true, 9_000_000, 1_200_000)).toBe(true)
  expect(isPhoto(true, 400_000, 300_000)).toBe(false)
  expect(isPhoto(false, 9_000_000, 1_200_000)).toBe(false)
})
