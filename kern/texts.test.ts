import { expect, it } from 'vitest'
import { exact, signed } from './texts.ts'

it('writes heights with their sign', () => {
  expect([0, 2.9, -0.2, -0.015, 0.0004, -0.0004].map(signed)).toEqual(['±0,00', '+2,90', '−0,20', '−0,015', '±0,00', '±0,00'])
})
it('adds a third decimal only where it matters', () => {
  expect([0.06, 0.065, 0.1 + 0.2, 12].map(exact)).toEqual(['0,06', '0,065', '0,30', '12,00'])
})
