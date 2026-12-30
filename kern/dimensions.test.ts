import { describe, expect, it } from 'vitest'
import { clearSpans, furnitureGaps, heightSpans, type Span } from './dimensions.ts'
import { floorPlan } from './plan.ts'
import type { Vec2 } from './plane.ts'
import { houseSchema, type House } from './schema.ts'
import { testHouse } from './testhouse.ts'

type Raw = ReturnType<typeof testHouse>
const build = (change: (raw: Raw) => void = () => {}): House => {
  const raw = testHouse()
  change(raw)
  return houseSchema.parse(raw)
}
const eg = (house: House) => house.geschosse[0]!
const lengths = (spans: Span[]) => spans.map((s) => Number(s.length.toFixed(3))).sort((a, b) => a - b)
const wall = (id: string, von: Vec2, bis: Vec2, staerke = 0.2) => ({ id, von, bis, staerke })
const table = (id: string, ort: Vec2, more = {}) => ({ id, name: id, art: 'tisch' as const, ort, breite: 1, tiefe: 0.6, hoehe: 0.75, ...more })
const turned = ([x, y]: Vec2, degrees: number): Vec2 => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [x * c - y * s, x * s + y * c]
}

describe('clear dimensions', () => {
  it('measures from wall surface to wall surface, whatever openings the walls have', () => {
    const house = build()
    const spans = clearSpans(house, eg(house))
    expect(lengths(spans)).toEqual([7.4, 9.4])
    const wide = spans.find((s) => s.length > 8)!
    expect([wide.from[0], wide.to[0]].sort()).toEqual([expect.closeTo(0.3), expect.closeTo(9.7)].sort())
    expect(wide.from[1]).toBeCloseTo(wide.to[1])
  })
  it('stops at an inner wall, also where it has a door', () => {
    const house = build((raw) => {
      raw.geschosse[0]!.waende!.push(wall('innen', [4, 0.15], [4, 7.85]))
      raw.geschosse[0]!.oeffnungen!.push({ id: 'innentuer', wand: 'innen', art: 'tuer', abstand: 3, breite: 1, hoehe: 2.1 })
    })
    expect(lengths(clearSpans(house, eg(house)))).toEqual([3.6, 5.6, 7.4, 7.4])
  })
  it('gives every section of a room with corners its own dimension', () => {
    const house = build((raw) => raw.geschosse[0]!.waende!.push(wall('a', [0.15, 5], [4, 5]), wall('b', [4, 4.9], [4, 7.85])))
    // The closet is 3.60 × 2.60; the L around it has 9.40 and 5.60 wide sections, 4.60 and 7.40 deep ones.
    const found = lengths(clearSpans(house, eg(house)))
    for (const length of [3.6, 2.6, 9.4, 5.6, 4.6, 7.4]) expect(found).toContainEqual(expect.closeTo(length, 2))
    expect(found).toHaveLength(6)
  })
  it('measures on across the border of two rooms without a wall between them', () => {
    const house = build((raw) => {
      raw.geschosse[0]!.raeume = [
        { id: 'k', name: 'Küche', umriss: [[0.3, 0.3], [4, 0.3], [4, 7.7], [0.3, 7.7]] },
        { id: 'w', name: 'Wohnen', umriss: [[4, 0.3], [9.7, 0.3], [9.7, 7.7], [4, 7.7]] },
      ]
    })
    expect(lengths(clearSpans(house, eg(house)))).toEqual([7.4, 9.4])
  })
  it('takes no slivers from walls that miss each other by millimetres', () => {
    const house = build((raw) => raw.geschosse[0]!.waende!.push(wall('innen', [4, 0.305], [4, 7.695])))
    expect(lengths(clearSpans(house, eg(house)))).toEqual([3.6, 5.6, 7.39, 7.39].map((n) => expect.closeTo(n, 1)))
  })
  it('measures along a slanted wall at both of its ends', () => {
    const house = build((raw) => raw.geschosse[0]!.waende!.push(wall('schraeg', [4, 0.15], [6, 7.85])))
    const [short, long] = lengths(clearSpans(house, eg(house)).filter((s) => Math.abs(s.from[1] - s.to[1]) < 1e-6 && Math.min(s.from[0], s.to[0]) < 0.31))
    // The axis stands at 4 + 2 (y − 0.15) / 7.7, its left face half a thickness beside it.
    const face = (y: number) => 4 + (2 * (y - 0.15)) / 7.7 - (0.1 * Math.hypot(2, 7.7)) / 7.7 - 0.3
    expect(short).toBeCloseTo(face(0.3), 3)
    expect(long).toBeCloseTo(face(7.7), 3)
  })
  it('does not depend on the direction of the walls', () => {
    const house = build((raw) => {
      const storey = raw.geschosse[0]!
      storey.umriss = storey.umriss.map((p) => turned(p, 30))
      storey.waende = storey.waende!.map((w) => ({ ...w, von: turned(w.von, 30), bis: turned(w.bis, 30) }))
    })
    expect(lengths(clearSpans(house, eg(house)))).toEqual([7.4, 9.4])
  })
  it('measures around a chimney in the middle on each of its sides', () => {
    const house = build((raw) => raw.geschosse[0]!.waende!.push(wall('kamin', [4.5, 4], [5.5, 4], 1)))
    expect(lengths(clearSpans(house, eg(house)))).toEqual([3.2, 3.2, 4.2, 4.2, 7.4, 7.4, 9.4, 9.4])
  })
  it.each([['eg-n', 9.4], ['eg-s', 9.4], ['eg-o', 7.4], ['eg-w', 7.4]])('ends at walls only, not where the storey is open: without %s', (id, left) => {
    const house = build((raw) => Object.assign(raw.geschosse[0]!, { waende: raw.geschosse[0]!.waende!.filter((w) => w.id !== id), oeffnungen: [] }))
    expect(lengths(clearSpans(house, eg(house)))).toEqual([left])
  })
  it('gives nothing between a wall and an open side, whichever comes first', () => {
    for (const degrees of [0, 90, 180, 270]) {
      const house = build((raw) => {
        const storey = raw.geschosse[0]!
        // One long wall in the middle of an open storey.
        Object.assign(storey, { umriss: storey.umriss.map((p) => turned(p, degrees)), oeffnungen: [], waende: [wall('mitte', turned([0, 4], degrees), turned([10, 4], degrees))] })
      })
      expect(clearSpans(house, eg(house))).toEqual([])
    }
  })
  it('stands clear of the walls beside it and keeps narrow niches', () => {
    const house = build((raw) => raw.geschosse[0]!.waende!.push(wall('vorsatz', [0.15, 7.4], [9.85, 7.4])))
    const spans = clearSpans(house, eg(house))
    // Behind the inner wall 0.20 m are left.
    expect(lengths(spans)).toEqual([0.2, 7, 9.4, 9.4])
    const room = spans.find((s) => s.length > 9 && s.from[1] < 7.3)!.from[1]
    expect(Math.min(room - 0.3, 7.3 - room)).toBeCloseTo(0.35)
  })
  it('gives nothing without walls to measure from', () => {
    const none = build((raw) => Object.assign(raw.geschosse[0]!, { waende: [], oeffnungen: [] }))
    expect(clearSpans(none, eg(none))).toEqual([])
  })
  it('stays quick with as many walls as a file may have', () => {
    const many = build((raw) => raw.geschosse[0]!.waende!.push(...Array.from({ length: 196 }, (_, i): ReturnType<typeof wall> => {
      const [x, y] = [0.6 + (i % 14) * 0.65, 0.6 + Math.floor(i / 14) * 0.5]
      return wall(`w${i}`, [x, y], [x + 0.3, y + (i % 3) * 0.1], 0.05)
    })))
    const start = performance.now()
    expect(clearSpans(many, eg(many)).length).toBeGreaterThan(100)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

describe('distances to the lines of clear height', () => {
  const attic = (change: (raw: Raw) => void = () => {}) => {
    const house = build((raw) => {
      raw.dach!.kniestock = 0.5
      change(raw)
    })
    const storey = house.geschosse[1]!
    return heightSpans(house, storey, floorPlan(house, storey).heights)
  }
  const inset = (height: number) => (height - 0.5) / Math.tan(Math.PI / 6) - 0.3
  it('measures horizontally from the inner surface of the wall, on both sides of the roof', () => {
    const spans = attic()
    for (const height of [1, 2]) {
      expect(spans.filter((s) => s.height === height).map((s) => s.length)).toEqual([expect.closeTo(inset(height)), expect.closeTo(inset(height))])
    }
    for (const { from, to } of spans) expect(from[0]).toBeCloseTo(to[0])
  })
  it('measures from a wall that stands further inside', () => {
    const spans = attic((raw) => raw.geschosse[1]!.waende!.push(wall('abseite', [0.15, 1.5], [9.85, 1.5])))
    expect(spans.filter((s) => s.height === 2).map((s) => s.length).sort()).toEqual([expect.closeTo(inset(2) + 0.3 - 1.6), expect.closeTo(inset(2))])
  })
  it('measures from a slanted wall at both of its ends', () => {
    const spans = attic((raw) => raw.geschosse[1]!.waende!.push(wall('schraeg', [0.15, 0.8], [9.85, 1.8])))
    const face = (x: number) => 0.8 + (x - 0.15) / 9.7 + (0.1 * Math.hypot(9.7, 1)) / 9.7
    const line = inset(2) + 0.3
    const found = spans.filter((s) => s.height === 2).map((s) => s.length).sort((a, b) => a - b)
    expect(found).toEqual([line - face(9.7), line - face(0.3), inset(2)].map((n) => expect.closeTo(n, 3)))
  })
  it('gives each room its own distances', () => {
    const spans = attic((raw) => raw.geschosse[1]!.waende!.push(wall('innen', [4, 0.15], [4, 7.85])))
    expect(spans.filter((s) => s.height === 1)).toHaveLength(4)
  })
  it('turns with the ridge and works on all four sides of a hipped roof', () => {
    const along = attic((raw) => { raw.dach!.firstrichtung = 'y' })
    for (const { from, to } of along) expect(from[1]).toBeCloseTo(to[1])
    const hipped = attic((raw) => { raw.dach!.form = 'walmdach' })
    expect(hipped.filter((s) => s.height === 1).map((s) => s.length)).toEqual(Array(4).fill(expect.closeTo(inset(1))))
  })
  it('follows a dormer, where the line lies further forward, and measures no cheeks', () => {
    // 45 degrees: 1 m at 0.5 and 2 m at 1.5 from the outer face; in the dormer 2 m begin at its front wall, at 1.2.
    const dormer = { id: 'gaube', seite: 'klein' as const, abstand: 3, breite: 4, zurueck: 1, hoehe: 2.5, wandstaerke: 0.2 }
    const spans = attic((raw) => Object.assign(raw.dach!, { neigung: 45, gauben: [dormer] }))
    expect(spans.filter((s) => s.height === 1).map((s) => s.length)).toEqual([expect.closeTo(0.2), expect.closeTo(0.2)])
    const two = spans.filter((s) => s.height === 2)
    expect(lengths(two)).toEqual([0.9, 1.2, 1.2, 1.2])
    const inside = two.find((s) => s.length < 1)!
    expect(inside.from[1]).toBeCloseTo(0.3)
    expect(inside.from[0]).toBeGreaterThan(3.2)
    expect(inside.from[0]).toBeLessThan(6.8)
  })
  it('gives nothing in a storey below another one', () => {
    const house = build()
    expect(heightSpans(house, eg(house), floorPlan(house, eg(house)).heights)).toEqual([])
  })
})

describe('distances of furniture', () => {
  const gaps = (moebel: ReturnType<typeof table>[], id = 'x', change: (raw: Raw) => void = () => {}) => {
    const house = build((raw) => {
      raw.geschosse[0]!.moebel = moebel
      change(raw)
    })
    const found = furnitureGaps(house, eg(house))(id)
    return Object.fromEntries(Object.entries(found).map(([side, s]) => [side, s && Number(s.length.toFixed(3))]))
  }
  it('measures to the walls on all four sides, as seen from its front', () => {
    // Front faces −y: left is −x.
    expect(gaps([table('x', [3, 2])])).toEqual({ front: 1.4, right: 6.2, back: 5.4, left: 2.2 })
    expect(gaps([table('x', [3, 2], { drehung: 180 })])).toEqual({ front: 5.4, right: 2.2, back: 1.4, left: 6.2 })
    expect(gaps([table('x', [3, 2], { drehung: 90 })])).toEqual({ front: 6.4, right: 5.2, back: 2.4, left: 1.2 })
  })
  it('measures to other furniture before the wall, also when only a corner stands in the way', () => {
    expect(gaps([table('x', [3, 2]), table('y', [5, 2.5])])).toEqual({ front: 1.4, right: 1, back: 5.4, left: 2.2 })
    expect(gaps([table('x', [3, 2]), table('y', [3.9, 4])]).back).toBe(1.4)
    expect(gaps([table('x', [3, 2]), table('y', [4.1, 4])]).back).toBe(5.4)
  })
  it('does not see what stands beside or behind the side', () => {
    expect(gaps([table('x', [3, 2]), table('y', [4, 2])])).toEqual({ front: 1.4, right: 0, back: 5.4, left: 2.2 })
  })
  it('counts an overlap as no distance', () => {
    expect(gaps([table('x', [3, 0.5])]).front).toBe(0)
    expect(gaps([table('x', [3, 2]), table('y', [3.8, 2])]).right).toBe(0)
  })
  it('passes under and over things at another height', () => {
    expect(gaps([table('x', [3, 2]), table('lampe', [5, 2], { unterkante: 1.5, hoehe: 0.3 })]).right).toBe(6.2)
    expect(gaps([table('x', [3, 2]), table('schrank', [5, 2], { unterkante: 0.7, hoehe: 0.3 })]).right).toBe(1)
  })
  it('does not see what it stands on, nor what stands on it', () => {
    const both = [table('x', [3, 2]), table('lampe', [3, 2], { unterkante: 0.75, breite: 0.3, tiefe: 0.3, hoehe: 0.3 })]
    expect(gaps(both, 'lampe')).toEqual({ front: 1.55, right: 6.55, back: 5.55, left: 2.55 })
    // Also when it is wider than what it stands on.
    const plate = table('platte', [3, 2], { unterkante: 0.75, breite: 1.4, tiefe: 1, hoehe: 0.05 })
    expect(gaps([table('x', [3, 2]), plate])).toEqual({ front: 1.4, right: 6.2, back: 5.4, left: 2.2 })
  })
  it('sees long things whose middle lies behind the side or beyond something nearer', () => {
    // At 135° its middle lies beside the table; its near face crosses x = 3.5 at 2.7 − 0.1 √2.
    const slanted = gaps([table('x', [3, 2]), table('brett', [4, 2.2], { breite: 4, tiefe: 0.2, drehung: 135 })])
    expect(slanted.back).toBeCloseTo(2.7 - 0.1 * Math.SQRT2 - 2.3, 2)
    expect(slanted.right).toBeCloseTo(3.9 - 0.1 * Math.SQRT2 - 3.5, 2)
    // The post is met at 3.55, but the board, whose middle lies at 4.5, begins at 3.
    expect(gaps([table('x', [3, 2]), table('pfosten', [3.4, 3.6], { breite: 0.1, tiefe: 0.1 }), table('brett', [2.7, 4.5], { breite: 3, tiefe: 0.2, drehung: 90 })]).back).toBe(0.7)
  })
  it('measures at right angles to a turned side', () => {
    const { right } = gaps([table('x', [5, 4], { drehung: 30 })])
    // The corner (0.5, −0.3) turned by 30° stands at 5.583 and reaches the east face first along the side's direction.
    const corner = 5 + 0.5 * Math.cos(Math.PI / 6) + 0.3 * Math.sin(Math.PI / 6)
    expect(right).toBeCloseTo((9.7 - corner) / Math.cos(Math.PI / 6), 2)
  })
  it('draws the distance from its side to the place that is nearest', () => {
    const house = build((raw) => { raw.geschosse[0]!.moebel = [table('x', [3, 2]), table('y', [3.9, 4])] })
    const { back, front } = furnitureGaps(house, eg(house))('x')
    expect(front).toMatchObject({ from: [expect.closeTo(3), expect.closeTo(1.7)], to: [expect.closeTo(3), expect.closeTo(0.3)] })
    expect(back!.from[0]).toBeCloseTo(3.4)
    expect(back!.to).toEqual([expect.closeTo(3.4), expect.closeTo(3.7)])
  })
  it('knows no distance where nothing stands, and nothing of unknown furniture', () => {
    const none = { front: null, right: null, back: null, left: null }
    expect(gaps([table('x', [3, 2])], 'x', (raw) => Object.assign(raw.geschosse[0]!, { waende: [], oeffnungen: [] }))).toEqual(none)
    expect(gaps([], 'fehlt')).toEqual(none)
  })
})
