import { describe, expect, it } from 'vitest'
import { areaInside, areaOutside, unionArea } from './area.ts'
import type { Vec2 } from './plane.ts'

const box = (x: number, y: number, w: number, h: number): Vec2[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
const turned = (outline: Vec2[], degrees: number): Vec2[] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return outline.map(([x, y]) => [700 + x * c - y * s, -900 + x * s + y * c])
}

describe('areas of outlines', () => {
  it.each([0, 4, 45, 90, 133.7, 271.3])('does not count shared edges or overlaps twice, turned by %d°', (degrees) => {
    const [house, terrace, stair] = [box(0, 0, 10, 8), box(4, -3.5, 6, 3.5), box(0, 0, 2, 2)].map((b) => turned(b, degrees)) as [Vec2[], Vec2[], Vec2[]]
    expect(unionArea([house])).toBeCloseTo(80, 4)
    expect(unionArea([house, terrace, stair])).toBeCloseTo(101, 4)
    expect(areaOutside([house], house)).toBeCloseTo(0, 4)
    expect(areaInside([house], terrace)).toBeCloseTo(0, 4)
  })
  it('does not depend on the direction of the corners', () => {
    expect(unionArea([box(0, 0, 2, 2), box(1, 0, 2, 2).reverse()])).toBeCloseTo(6)
    expect(areaInside([box(0, 0, 2, 2)], box(1, 0, 2, 2).reverse())).toBeCloseTo(2)
  })
  it('measures against a zone with a notch', () => {
    const zone: Vec2[] = [[0, 0], [10, 0], [10, 10], [6, 10], [6, 5], [4, 5], [4, 10], [0, 10]]
    expect(areaOutside([box(3, 4, 4, 3)], zone)).toBeCloseTo(4)
    expect(areaInside([box(3, 4, 4, 3)], zone)).toBeCloseTo(8)
  })
  it('counts separate parts and an empty list', () => {
    expect(unionArea([box(0, 0, 1, 1), box(5, 5, 2, 2)])).toBeCloseTo(5)
    expect(unionArea([])).toBe(0)
  })
})
