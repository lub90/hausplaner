import { expect, it } from 'vitest'
import { overlap, strip, textTurn, type Vec2 } from './plane.ts'

it('turns texts so that they read from below or from the right', () => {
  // y points down on a page.
  const turn = (x: number, y: number) => textTurn([5, 5], [5 + x, 5 + y])
  expect(turn(1, 0)).toBeCloseTo(0)
  expect(turn(-1, 0)).toBeCloseTo(0)
  expect(turn(0, 1)).toBeCloseTo(-90)
  expect(turn(0, -1)).toBeCloseTo(-90)
  expect(turn(1, 1)).toBeCloseTo(45)
  expect(turn(-1, -1)).toBeCloseTo(45)
  expect(turn(-1, 1)).toBeCloseTo(-45)
})

it('knows whether two rectangles cover each other, also turned ones', () => {
  const square: Vec2[] = [[0, 0], [2, 0], [2, 2], [0, 2]]
  const moved = (x: number, y: number) => square.map((p): Vec2 => [p[0] + x, p[1] + y])
  expect(overlap(square, moved(1, 1))).toBe(true)
  expect(overlap(square, moved(2, 0))).toBe(false)
  expect(overlap(square, moved(0, 3))).toBe(false)
  // A slanted bar past the corner 2, 2: the boxes around them meet, they do not.
  expect(overlap(square, strip([1, 3.5], [3.5, 1], 0.2))).toBe(false)
  expect(overlap(square, strip([1, 2.5], [2.5, 1], 0.2))).toBe(true)
  expect(overlap(square, [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]])).toBe(true)
})
