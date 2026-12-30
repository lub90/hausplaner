import { expect, it } from 'vitest'
import { verticalAngle } from './view.ts'

const horizontal = (aspect: number) => (2 * Math.atan(Math.tan((verticalAngle(aspect) * Math.PI) / 360) * aspect) * 180) / Math.PI

it.each([16 / 9, 16 / 10, 4 / 3])('sees 80 degrees across on a common screen (%d)', (aspect) => {
  expect(horizontal(aspect)).toBeCloseTo(80)
})
it('sees enough height on very wide screens and is not stretched on narrow ones', () => {
  expect(verticalAngle(3.5)).toBe(45)
  expect(verticalAngle(0.5)).toBe(75)
})
