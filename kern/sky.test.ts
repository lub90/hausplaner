import { describe, expect, it } from 'vitest'
import { skyLight, type Sky } from './sky.ts'
import { directionOf } from './sun.ts'

/** Light on a horizontal place under the open sky, added up over the whole sky. */
function onGround({ luminance }: Sky) {
  let sum = 0
  const [rings, sectors] = [180, 180]
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < sectors; k++) {
      const altitude = ((i + 0.5) / rings) * 90
      const azimuth = ((k + 0.5) / sectors) * 360
      const angle = (altitude * Math.PI) / 180
      sum += luminance(directionOf({ altitude, azimuth })) * Math.sin(angle) * Math.cos(angle) * (Math.PI / 2 / rings) * ((2 * Math.PI) / sectors)
    }
  }
  return sum
}
const sun = (altitude: number) => ({ altitude, azimuth: 180 })
const up = (altitude: number, azimuth = 0) => directionOf({ altitude, azimuth })

describe('overcast sky', () => {
  it('has the light of the formula, three times as bright overhead as at the horizon', () => {
    const sky = skyLight('bewoelkt', sun(30))
    // 0.3 + 21 × sin 30°
    expect(sky.horizontal).toBeCloseTo(10.8, 6)
    expect(onGround(sky)).toBeCloseTo(10.8, 2)
    expect(sky.luminance(up(90)) / sky.luminance(up(0))).toBeCloseTo(3, 6)
    expect(sky.luminance(up(40, 10))).toBeCloseTo(sky.luminance(up(40, 200)), 9)
    expect(sky.sun).toBeNull()
  })
  it('is the reference sky of 10 klx without a place', () => {
    const sky = skyLight('bewoelkt', null)
    expect(sky.horizontal).toBe(10)
    expect(onGround(sky)).toBeCloseTo(10, 2)
  })
})

describe('clear sky', () => {
  it('has the light of the formulas', () => {
    const sky = skyLight('sonnig', sun(30))
    // 127.5 e^(-0.21 / 0.5) and 0.8 + 15.5 √0.5
    expect(sky.sun!.illuminance).toBeCloseTo(83.774, 2)
    expect(sky.sun!.direction).toEqual(directionOf(sun(30)))
    expect(sky.horizontal).toBeCloseTo(11.760, 2)
    expect(onGround(sky) / sky.horizontal).toBeCloseTo(1, 2)
  })
  it('is brightest around the sun', () => {
    const { luminance } = skyLight('sonnig', sun(30))
    expect(luminance(up(30, 180))).toBeGreaterThan(5 * luminance(up(60, 0)))
  })
})

it('gives no light once the sun is down, and none by guess without a place', () => {
  for (const kind of ['sonnig', 'bewoelkt'] as const) {
    const night = skyLight(kind, sun(-0.1))
    expect([night.horizontal, night.sun, night.luminance(up(90))]).toEqual([0, null, 0])
  }
  // Sunshine needs a sun position.
  expect(skyLight('sonnig', null)).toMatchObject({ kind: 'bewoelkt', horizontal: 10, sun: null })
})
