import { expect, it } from 'vitest'
import { directionOf, stride, turn, type Direction } from './controls.ts'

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

it('knows W A S D and the arrows', () => {
  expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(directionOf)).toEqual(['forward', 'left', 'back', 'right'])
  expect(['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].map(directionOf)).toEqual(['forward', 'left', 'back', 'right'])
  expect(directionOf('KeyX')).toBeUndefined()
})
it('turns right and up with the captured mouse, the other way when dragging', () => {
  const view = { heading: 90, pitch: 0 }
  expect(turn(view, 100, -100, true)).toEqual({ heading: expect.closeTo(78), pitch: expect.closeTo(12) })
  expect(turn(view, 100, -100, false)).toEqual({ heading: expect.closeTo(102), pitch: expect.closeTo(-12) })
})
it('never tips over', () => {
  expect(turn({ heading: 0, pitch: 80 }, 0, -1000, true).pitch).toBe(85)
  expect(turn({ heading: 0, pitch: -80 }, 0, 1000, true).pitch).toBe(-85)
})
