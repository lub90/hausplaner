import { expect, it } from 'vitest'
import { eyeHeight, verticalAngle } from './view.ts'

const horizontal = (aspect: number) => (2 * Math.atan(Math.tan((verticalAngle(aspect) * Math.PI) / 360) * aspect) * 180) / Math.PI

it.each([16 / 9, 16 / 10, 4 / 3])('sees 80 degrees across on a common screen (%d)', (aspect) => {
  expect(horizontal(aspect)).toBeCloseTo(80)
})
it('sees enough height on very wide screens and is not stretched on narrow ones', () => {
  expect(verticalAngle(3.5)).toBe(45)
  expect(verticalAngle(0.5)).toBe(75)
})
it('looks with the eyes of a person 1.70 m tall and bends down under a slope', () => {
  expect(eyeHeight(100, Infinity)).toBeCloseTo(101.58)
  expect(eyeHeight(100, 101.71)).toBeCloseTo(101.58)
  expect(eyeHeight(100, 101.2)).toBeCloseTo(101.08)
})
