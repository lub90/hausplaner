import { expect, it } from 'vitest'
import { stride, type Direction } from './controls.ts'

const go = (keys: Direction[], heading: number, run = false) => stride(new Set(keys), heading, run, 1)

it('walks where the viewer looks', () => {
  expect(go(['forward'], 0)).toEqual([expect.closeTo(2.2), expect.closeTo(0)])
  expect(go(['forward'], 90)).toEqual([expect.closeTo(0), expect.closeTo(2.2)])
  expect(go(['back'], 90)).toEqual([expect.closeTo(0), expect.closeTo(-2.2)])
})
it('steps sideways: looking north, left is west', () => {
  expect(go(['left'], 90)).toEqual([expect.closeTo(-2.2), expect.closeTo(0)])
  expect(go(['right'], 90)).toEqual([expect.closeTo(2.2), expect.closeTo(0)])
})
it('is not faster diagonally, but when running', () => {
  expect(Math.hypot(...go(['forward', 'left'], 30))).toBeCloseTo(2.2)
  expect(Math.hypot(...go(['forward'], 30, true))).toBeCloseTo(6)
})
it('stands still with opposite or no keys', () => {
  expect(go(['forward', 'back'], 30)).toEqual([0, 0])
  expect(go([], 30)).toEqual([0, 0])
})
