import { describe, expect, it } from 'vitest'
import { railings } from './house.ts'
import type { Vec2 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

function world(change: (h: any) => void = () => {}) {
  const h = testHouse()
  change(h)
  const [house, plot] = [parseHouse(JSON.stringify(h)), parsePlot(JSON.stringify(testPlot()))]
  if (!house.ok || !plot.ok) throw new Error(JSON.stringify([house, plot]))
  return createWorld(plot.value, house.value)
}
const lines = (change?: (h: any) => void) =>
  railings(world(change).house!).map((r) => [...r.from, ...r.to].map((v) => Math.round(v * 10) / 10))
const turned = (h: any) =>
  (h.geschosse[0].treppen = [{
    id: 'treppe', von: [2, 6], bis: [4, 6], breite: 1, steigungen: 8, nach: 'dg',
    podeste: [{ umriss: [[4, 4.4], [5, 4.4], [5, 6.5], [4, 6.5]], von: [4, 4.9], bis: [2, 4.9], steigungen: 8 }],
  }])

describe('railings', () => {
  it('guard the hole except where the stair arrives', () => {
    // The stair of the test house climbs along x from 2 to 6; its last three steps are at most 0.6 m below.
    expect(railings(world().house!).every((r) => r.height === 3)).toBe(true)
    const found = lines()
    expect(found).toHaveLength(3)
    expect(found).toContainEqual([2, 6.5, 2, 5.5])
    expect(found.some(([x0, , x1]) => x0 === 6 && x1 === 6)).toBe(false)
  })
  it('leave only the arrival open at a stair with landing', () => {
    // At x = 2 the second flight arrives (y 4.4 to 5.4), the first one starts far below.
    const west = lines(turned).filter(([x0, , x1]) => x0 === 2 && x1 === 2)
    expect(west).toEqual([[2, 6.5, 2, 5.4]])
  })
  it('are not needed at a wall', () => {
    const wall = (h: any) => h.geschosse[1].waende.push({ id: 'w', von: [1.95, 5], bis: [1.95, 7], staerke: 0.1 })
    expect(lines(wall)).not.toContainEqual([2, 6.5, 2, 5.5])
  })
  it('are found quickly even around an absurdly large stair', () => {
    const start = performance.now()
    lines((h) => Object.assign(h.geschosse[0].treppen[0], { von: [-1000, 6], bis: [1000, 6] }))
    expect(performance.now() - start).toBeLessThan(500)
  })
  it('do not exist without a stair', () => expect(lines((h) => (h.geschosse[0].treppen = []))).toEqual([]))
})

describe('walking at a stairwell', () => {
  const walk = (w: ReturnType<typeof world>, from: Vec2, feet: number, to: Vec2) => {
    let at = { x: from[0], y: from[1], feet }
    for (let i = 0; i < 100; i++) at = w.move(at, [(to[0] - from[0]) / 100, (to[1] - from[1]) / 100])
    return at
  }
  it('does not fall into the hole', () => {
    const at = walk(world(), [1, 6], 103, [3, 6])
    expect(at.feet).toBeCloseTo(103)
    expect(at.x).toBeLessThanOrEqual(2)
  })
  it('does not fall from one flight onto the other', () => {
    expect(walk(world(turned), [2.4, 4.9], 102.8, [2.4, 6]).feet).toBeGreaterThan(102)
  })
})
