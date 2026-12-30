import { describe, expect, it } from 'vitest'
import { railings, slabs } from './house.ts'
import { contains, type Vec2 } from './plane.ts'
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
    // 0.6 m below the top is 0.1 m before the last tread but two: 6 - 4 * (0.6 / 3) - half a tread.
    const ends = found.filter(([, y0, , y1]) => y0 === y1).map(([x0, , x1]) => Math.max(x0!, x1!))
    expect(ends).toEqual([5.1, 5.1])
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
  it('stay few around an absurdly large stair', () => {
    // Edges are looked at in at most 400 parts, so a side has one railing at most.
    const found = lines((h) => Object.assign(h.geschosse[0].treppen[0], { von: [-1000, 6], bis: [1000, 6] }))
    expect(found).toHaveLength(3)
  })
  it('do not exist without a stair', () => expect(lines((h) => (h.geschosse[0].treppen = []))).toEqual([]))
})

describe('a last flight that ends inside the rectangle', () => {
  it.each([2.1, 2.5, 3])('is reached over the floor beside the hole, end at %d m', (end) => {
    const shorter = (h: any) => {
      turned(h)
      Object.assign(h.geschosse[0].treppen[0].podeste[0], { bis: [end, 4.9], steigungen: 7 })
      h.geschosse[0].treppen[0].steigungen = 9
    }
    const w = world(shorter)
    let at = { x: 1.4, y: 6, feet: 100 }
    const go = (x: number, y: number) => {
      const [dx, dy] = [(x - at.x) / 200, (y - at.y) / 200]
      for (let i = 0; i < 200; i++) at = w.move(at, [dx, dy])
      expect([at.x, at.y]).toEqual([expect.closeTo(x), expect.closeTo(y)])
      return at.feet
    }
    go(4.5, 6), go(4.5, 4.9)
    expect(go(1.4, 4.9)).toBeCloseTo(103)
    go(4.5, 4.9), go(4.5, 6)
    expect(go(1.4, 6)).toBeCloseTo(100)
    // No railing across the arrival.
    expect(railings(w.house!).some((r) => Math.abs(r.from[0] - end) < 0.01 && Math.abs(r.to[0] - end) < 0.01)).toBe(false)
  })
  it('leaves a clean corner in the hole', () => {
    const [hole] = slabs(world((h) => (turned(h), (h.geschosse[0].treppen[0].podeste[0].bis = [3, 4.9]))).house!)[1]!.holes
    expect(hole).toHaveLength(6)
    for (const p of [[3, 4.4], [5, 4.4], [5, 6.5], [2, 6.5], [2, 5.4], [3, 5.4]]) {
      expect(hole).toContainEqual(p.map((v) => expect.closeTo(v)))
    }
  })
  it('works in the middle and across', () => {
    const across = (h: any) => {
      // Up along x, then to the left along y, ending 1 m before the landing's far side.
      h.geschosse[0].treppen = [{
        id: 'treppe', von: [2, 3], bis: [4, 3], breite: 1, steigungen: 8, nach: 'dg',
        podeste: [{ umriss: [[4, 2.5], [6, 2.5], [6, 6.5], [5.5, 6.5], [5.5, 3.5], [4, 3.5]], von: [4.9, 3.5], bis: [4.9, 5.5], steigungen: 8 }],
      }]
    }
    const [hole] = slabs(world(across).house!)[1]!.holes
    expect(contains(hole!, [4.9, 5.4])).toBe(true)
    expect(contains(hole!, [4.9, 5.6])).toBe(false)
    expect(contains(hole!, [5.8, 5.6])).toBe(true)
    expect(contains(hole!, [4, 5.6])).toBe(true)
  })
  it('keeps the hole of a slanted stair around its parts', () => {
    const turn = ([x, y]: Vec2): Vec2 => [5 + (x - 3.5) * 0.8 - (y - 5.45) * 0.6, 4 + (x - 3.5) * 0.6 + (y - 5.45) * 0.8]
    const slanted = (h: any) => {
      turned(h)
      const [t] = h.geschosse[0].treppen
      Object.assign(t, { von: turn(t.von), bis: turn(t.bis) })
      Object.assign(t.podeste[0], { von: turn(t.podeste[0].von), bis: turn(t.podeste[0].bis), umriss: t.podeste[0].umriss.map(turn) })
    }
    const [hole] = slabs(world(slanted).house!)[1]!.holes
    for (const p of [[2.1, 4.5], [4.9, 4.5], [4.9, 6.4], [2.1, 6.4]] as Vec2[]) expect(contains(hole!, turn(p))).toBe(true)
    for (const p of [[1.9, 5], [5.1, 5], [3, 4.3], [3, 6.6]] as Vec2[]) expect(contains(hole!, turn(p))).toBe(false)
  })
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
  // The slope at x = 5.6 lies 0.21 m below the attic, at x = 5.0 0.66 m.
  it.each([[5.6, true], [5.25, true], [4.95, false]])('steps down sideways at %d m only up to 0.6 m', (x, reached) => {
    const at = walk(world(), [x, 6.9], 103, [x, 6.2])
    expect(at.feet < 102.99).toBe(reached)
  })
  it('puts railings of a basement stair on the ground floor', () => {
    const cellar = (h: any) => {
      h.geschosse.unshift({ id: 'ug', name: 'UG', hoehe_ok: -2.8, deckenstaerke: 0.4, umriss: h.geschosse[0].umriss, treppen: [{ ...h.geschosse[0].treppen[0], id: 'kt', nach: 'eg' }] })
      h.geschosse[1].treppen = []
    }
    const found = railings(world(cellar).house!)
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((r) => r.height === 0)).toBe(true)
  })
})
