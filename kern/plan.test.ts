import { describe, expect, it } from 'vitest'
import { contains, signedArea, type Vec2 } from './plane.ts'
import { floorPlan } from './plan.ts'
import { testHouse, threeWalls } from './testhouse.ts'
import { parseHouse } from './validate.ts'

/** The test house: 10 × 8 m, walls of 0.3 m, door at 4 to 5 m and window at 7 to 8.5 m along the south wall from x = 0.15. */
function plan(level = 0, change: (h: any) => void = () => {}) {
  const raw: any = testHouse()
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  if (!house.ok) throw new Error(house.errors.join())
  return floorPlan(house.value, house.value.geschosse[level]!)
}
const area = (paths: Vec2[][]) => paths.reduce((all, p) => all + signedArea(p), 0)
const room = (id: string, umriss: number[][], change: object = {}) => ({ id, name: id, umriss, ...change })
const noOpenings = (h: any) => (h.geschosse[0].oeffnungen = [])
const chain = (p: ReturnType<typeof plan>, side: string, row = 0) => p.dimensions.filter((d) => d.side === side)[row]?.points

describe('walls', () => {
  it('are one ring around the storey, corners filled', () => {
    // 10 × 8 m outside, 9.4 × 7.4 m inside.
    expect(area(plan(0, noOpenings).walls)).toBeCloseTo(80 - 69.56, 6)
  })
  it('are interrupted by openings that reach through 1 m', () => {
    // Door 1 m and window 1.5 m wide in a wall of 0.3 m.
    expect(area(plan().walls)).toBeCloseTo(10.44 - 0.3 - 0.45, 6)
    const { openings } = plan()
    expect(openings).toMatchObject([
      { id: 'tuer', art: 'tuer', cut: true, ends: [[expect.closeTo(4.15, 9), 0.15], [expect.closeTo(5.15, 9), 0.15]], thickness: 0.3, width: 1, height: 2.1, sill: 0 },
      { id: 'fenster', cut: true, width: 1.5, height: 2.2 },
    ])
  })
  it('go on below and above openings the cut does not meet', () => {
    const only = (bruestung: number, hoehe: number) => plan(0, (h) => (h.geschosse[0].oeffnungen = [{ id: 'f', wand: 'eg-s', art: 'fenster', abstand: 1, breite: 2, hoehe, bruestung }]))
    const cut = [[0.9, 1.2], [1, 0.8], [0, 1], [0, 1.01]].map(([sill, height]) => only(sill!, height!).openings[0]!.cut)
    expect(cut).toEqual([true, false, false, true])
    expect(area(only(1, 0.8).walls)).toBeCloseTo(10.44, 6)
  })
  it('keep the adjoining wall whole beside an opening in the corner', () => {
    // Both walls 0.4 m thick; the window starts at the corner of the axes and cuts only its own wall.
    const { walls } = plan(0, (h) => {
      Object.assign(h.geschosse[0], { waende: [
        { id: 's', von: [0.2, 0.2], bis: [9.8, 0.2], staerke: 0.4 }, { id: 'w', von: [0.2, 7.8], bis: [0.2, 0.2], staerke: 0.4 },
      ], oeffnungen: [{ id: 'f', wand: 's', art: 'fenster', abstand: 0, breite: 2, hoehe: 2 }] })
    })
    // West wall with the whole corner from y = 0 to 7.8, south wall from x = 2.2 to 9.8.
    expect(area(walls)).toBeCloseTo((7.8 + 7.6) * 0.4, 6)
    expect(walls.some((ring) => contains(ring, [0.3, 0.1]))).toBe(true)
  })
  it('end exactly at slanted corners', () => {
    // A corner cut off at 45°; the axes lie 0.2 m inside the outline.
    const k = 0.2 * Math.tan(Math.PI / 8)
    const outline: Vec2[] = [[0, 0], [10, 0], [10, 6], [8, 8], [0, 8]]
    const axis: Vec2[] = [[0.2, 0.2], [9.8, 0.2], [9.8, 6 - k], [8 - k, 7.8], [0.2, 7.8]]
    const { walls } = plan(0, (h) => Object.assign(h.geschosse[0], {
      umriss: outline, oeffnungen: [], waende: axis.map((p, i) => ({ id: `w${i}`, von: p, bis: axis[(i + 1) % 5], staerke: 0.4 })),
    }))
    const flat = walls.flat()
    expect(Math.max(...flat.map((p) => p[0]))).toBeCloseTo(10, 5)
    expect(Math.max(...flat.map((p) => p[1]))).toBeCloseTo(8, 5)
    // The whole outline is filled at the edge, the room is an inner ring.
    expect(walls.filter((ring) => signedArea(ring) > 0).map(signedArea)).toEqual([expect.closeTo(78, 5)])
    const k2 = 0.4 * Math.tan(Math.PI / 8)
    const inner: Vec2[] = [[0.4, 0.4], [9.6, 0.4], [9.6, 6 - k2], [8 - k2, 7.6], [0.4, 7.6]]
    expect(area(walls)).toBeCloseTo(78 - signedArea(inner), 5)
  })
  it('meet at a slant from both sides, whatever way they are drawn', () => {
    const angle = (turned: boolean) => plan(0, (h) => {
      const [a, b, c]: Vec2[] = [[2, 2], [6, 2], [8, 5]]
      const second = { id: 'b', staerke: 0.2, von: turned ? c : b, bis: turned ? b : c }
      Object.assign(h.geschosse[0], { oeffnungen: [], waende: [{ id: 'a', von: a, bis: b, staerke: 0.2 }, second] })
    }).walls
    // Mitred, the lengths of the axes count: 4 m and the root of 13.
    for (const turned of [false, true]) expect(area(angle(turned))).toBeCloseTo((4 + Math.sqrt(13)) * 0.2, 6)
  })
  it('of different thickness meet where their faces do', () => {
    const { walls } = plan(0, (h) => Object.assign(h.geschosse[0], { oeffnungen: [], waende: [
      { id: 'a', von: [2, 2], bis: [6, 2], staerke: 0.4 }, { id: 'b', von: [6, 2], bis: [8, 4], staerke: 0.2 },
    ] }))
    // Faces y = 1.8 and 2.2 of the one, 0.1 m on both sides of y = x - 4 of the other.
    const aside = 0.1 * Math.SQRT2
    for (const p of [[6.2 - aside, 2.2], [5.8 + aside, 1.8]]) expect(walls.flat()).toContainEqual(p.map((v) => expect.closeTo(v, 5)))
  })
  it.each([[[0, 1, 2]], [[2, 1, 0]], [[1, 2, 0]]])('meet in threes, listed as %j', (order) => {
    const { walls } = plan(0, (h) => Object.assign(h.geschosse[0], { oeffnungen: [], waende: order.map((i) => threeWalls.walls[i]) }))
    expect(walls).toHaveLength(1)
    for (const p of threeWalls.outline) expect(walls[0]).toContainEqual(p.map((v) => expect.closeTo(v, 5)))
    expect(area(walls)).toBeCloseTo(signedArea(threeWalls.outline), 5)
  })
  it('stop at very sharp corners instead of running far out', () => {
    const turn = (12 * Math.PI) / 180
    const { walls } = plan(0, (h) => Object.assign(h.geschosse[0], { oeffnungen: [], waende: [0, turn].map((a, i) => (
      { id: `w${i}`, von: [2, 2], bis: [2 + 4 * Math.cos(a), 2 + 4 * Math.sin(a)], staerke: 0.2 }
    )) }))
    // The faces would meet 0.95 m beyond the corner; 0.6 m is the most.
    expect(Math.min(...walls.flat().map((p) => p[0]))).toBeCloseTo(1.4, 1)
  })
  it('lower than the cut are kept apart', () => {
    // 30°, knee wall 0.5 m: 1 m high 0.866 m from the eaves, so the walls along the eaves are lower, the gables partly.
    const p = plan(1, (h) => (h.dach.kniestock = 0.5))
    const inset = 0.5 / Math.tan(Math.PI / 6)
    expect(area(p.walls)).toBeCloseTo(2 * 0.3 * (8 - 2 * inset), 5)
    expect(area(p.lowWalls)).toBeCloseTo(10.44 - 2 * 0.3 * (8 - 2 * inset), 5)
    expect(plan(1).lowWalls).toEqual([])
    expect(plan(0).lowWalls).toEqual([])
    const flat = plan(1, (h) => Object.assign(h.dach, { form: 'flachdach', neigung: 0, kniestock: 0.5 }))
    expect([area(flat.walls), area(flat.lowWalls)]).toEqual([0, expect.closeTo(10.44, 6)])
  })
  it('of other storeys are left out', () => {
    expect(area(plan(1, (h) => (h.geschosse[1].waende.length = 1)).walls)).toBeCloseTo(9.7 * 0.3, 6)
  })
})

describe('stairs', () => {
  it('show treads and the way up, below and above', () => {
    for (const level of [0, 1]) {
      const [stair] = plan(level).stairs
      expect(stair).toMatchObject({ id: 'treppe', walk: [[2, 6], [6, 6]], steps: 16, rise: 0.1875, run: 0.25 })
      expect(stair!.outline).toEqual([[2, 5.5], [6, 5.5], [6, 6.5], [2, 6.5]])
      expect(stair!.treads).toHaveLength(15)
      expect(stair!.treads[0]).toEqual([[2.25, 5.5], [2.25, 6.5]])
      expect(stair!.treads[14]).toEqual([[5.75, 5.5], [5.75, 6.5]])
    }
  })
  it('rise from the storey they start on', () => {
    const [up, below] = plan(1, (h) => {
      h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', waende: [], hoehe_ok: 2.8, treppen: [{ id: 'oben', von: [6, 2], bis: [2, 2], breite: 1, steigungen: 14, nach: 'dg' }] })
      h.geschosse[2].hoehe_ok = 5.6
      h.geschosse[0].treppen[0].nach = 'og'
    }).stairs
    expect(up).toMatchObject({ id: 'oben', rise: expect.closeTo(0.2, 9), covered: false })
    expect(below).toMatchObject({ id: 'treppe', rise: expect.closeTo(0.175, 9), covered: false })
  })
  it('from below give way to one that starts above them', () => {
    const stacked = (von: number[], bis: number[]) => plan(1, (h) => {
      h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', waende: [], hoehe_ok: 2.8, treppen: [{ id: 'oben', von, bis, breite: 1, steigungen: 14, nach: 'dg' }] })
      h.geschosse[2].hoehe_ok = 5.6
      h.geschosse[0].treppen[0].nach = 'og'
    }).stairs.map((s) => [s.id, s.covered])
    expect(stacked([6, 6], [2, 6])).toEqual([['oben', false], ['treppe', true]])
    const both = plan(0, (h) => h.geschosse[0].treppen.push({ ...h.geschosse[0].treppen[0], id: 'zweite' })).stairs
    expect(both.map((s) => s.covered)).toEqual([false, false])
    // Side by side they only touch.
    expect(stacked([6, 5], [2, 5])).toEqual([['oben', false], ['treppe', false]])
  })
  it('from below hide those from further down', () => {
    const { stairs } = plan(2, (h) => {
      h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', waende: [], hoehe_ok: 2.8, treppen: [{ id: 'oben', von: [6, 6], bis: [2, 6], breite: 1, steigungen: 14, nach: 'dg' }] })
      h.geschosse[2].hoehe_ok = 5.6
    })
    expect(stairs.map((s) => [s.id, s.covered])).toEqual([['oben', false], ['treppe', true]])
  })
  it('appear in every storey they pass, not in others', () => {
    const three = (nach: string) => (h: any) => {
      h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', waende: [], hoehe_ok: 2.8 })
      h.geschosse[2].hoehe_ok = 5.6
      h.geschosse[0].treppen[0].nach = nach
    }
    expect([0, 1, 2].map((level) => plan(level, three('dg')).stairs.length)).toEqual([1, 1, 1])
    expect([0, 1, 2].map((level) => plan(level, three('og')).stairs.length)).toEqual([1, 1, 0])
  })
})

describe('rooms', () => {
  const rooms = (list: object[], level = 0) => plan(level, (h) => (h.geschosse[level].raeume = list)).rooms
  it('carry area, living area and their clear size', () => {
    expect(rooms([room('a', [[0.3, 0.3], [4.3, 0.3], [4.3, 3.3], [0.3, 3.3]])])).toMatchObject([
      { name: 'a', floor: expect.closeTo(12, 6), living: expect.closeTo(12, 6), size: [expect.closeTo(4, 9), expect.closeTo(3, 9)] },
    ])
    // Not a rectangle: no size, because one pair of numbers would be wrong.
    expect(rooms([room('l', [[0.3, 0.3], [4.3, 0.3], [4.3, 1], [2, 1], [2, 3.3], [0.3, 3.3]])])[0]!.size).toBeNull()
  })
  it('have their text where the room is, also in an L and beside a stair', () => {
    const outline: Vec2[] = [[0.3, 0.3], [9.7, 0.3], [9.7, 1.3], [2.3, 1.3], [2.3, 7.7], [0.3, 7.7]]
    const [l] = rooms([room('l', outline)])
    expect(contains(outline, l!.at)).toBe(true)
    expect(l!.radius).toBeGreaterThan(0.9)
    // The stair covers y 5.5 to 6.5, x 2 to 6.
    const [around] = rooms([room('r', [[0.3, 4.5], [9.7, 4.5], [9.7, 7.7], [0.3, 7.7]])])
    expect(around!.at[0]).toBeGreaterThan(6)
  })
  it('keep a text even if a stair covers everything', () => {
    const [r] = rooms([room('r', [[3, 5.6], [5, 5.6], [5, 6.4], [3, 6.4]])])
    expect(r).toMatchObject({ at: [4, 6], radius: 0, floor: 0 })
  })
})

describe('sloping roof', () => {
  it('shows where the clear height is 1 m and 2 m', () => {
    // Knee wall 1 m, 30°: 2 m high 1.7321 m from the eaves, and 1 m right at them.
    const { heights } = plan(1)
    expect(heights.map((h) => h.height)).toEqual([2, 2])
    expect(heights.map((h) => h.line.map((p) => p.map((v) => Number(v.toFixed(3)))))).toEqual([[[0, 1.732], [10, 1.732]], [[0, 6.268], [10, 6.268]]])
    expect(plan(0).heights).toEqual([])
    expect(plan(1, (h) => (h.dach.kniestock = 0)).heights.map((h) => h.height)).toEqual([1, 1, 2, 2])
    expect(plan(1, (h) => (h.dach = null)).heights).toEqual([])
    // A storey under another one has a flat ceiling, even if it is lower than 2 m.
    const low = (h: any) => {
      noOpenings(h)
      h.geschosse[1].hoehe_ok = 1.9
      h.dach.kniestock = 0
    }
    expect(plan(0, low).heights).toEqual([])
  })
  it('has four such lines under a hip roof', () => {
    expect(plan(1, (h) => (h.dach.form = 'walmdach')).heights).toHaveLength(4)
  })
})

describe('dimensions', () => {
  it('give corners and openings, and the whole length', () => {
    const p = plan()
    expect(chain(p, 'south')).toEqual([0, 4.15, 5.15, 7.15, 8.65, 10].map((v) => expect.closeTo(v, 6)))
    expect(chain(p, 'south', 1)).toEqual([0, 10])
    // Nothing to divide: only the whole length.
    expect(p.dimensions.filter((d) => d.side === 'north')).toEqual([{ side: 'north', row: 0, points: [0, 10] }])
    expect(chain(p, 'west')).toEqual([0, 8])
  })
  it('follow a wall drawn the other way round and an outline given clockwise', () => {
    const p = plan(0, (h) => {
      const [wall] = h.geschosse[0].waende
      ;[wall.von, wall.bis] = [wall.bis, wall.von]
      h.geschosse[0].umriss = h.geschosse[0].umriss.toReversed()
    })
    // Openings 4 to 5 m and 7 to 8.5 m from x = 9.85 on, towards x = 0.
    expect(chain(p, 'south')).toEqual([0, 1.35, 2.85, 4.85, 5.85, 10].map((v) => expect.closeTo(v, 6)))
  })
  it('show the steps of an L, but nothing that lies behind another part', () => {
    const p = plan(0, (h) => {
      h.geschosse[0].umriss = [[0, 0], [10, 0], [10, 3], [4, 3], [4, 8], [0, 8]]
      h.geschosse[0].waende = []
      noOpenings(h)
    })
    expect(chain(p, 'north')).toEqual([0, 4, 10])
    expect(chain(p, 'east')).toEqual([0, 3, 8])
    expect(chain(p, 'south')).toEqual([0, 10])
    // Open to the west: the inner side faces south as well, but the lower arm hides it.
    const u = plan(0, (h) => {
      h.geschosse[0].umriss = [[0, 0], [10, 0], [10, 8], [2, 8], [2, 6], [8, 6], [8, 2], [0, 2]]
      h.geschosse[0].waende = [{ id: 'innen', von: [2, 6.15], bis: [8, 6.15], staerke: 0.3 }]
      h.geschosse[0].oeffnungen = [{ id: 'f', wand: 'innen', art: 'fenster', abstand: 1, breite: 1, hoehe: 2 }]
    })
    expect(chain(u, 'south')).toEqual([0, 10])
  })
  it('ignore points on a straight side', () => {
    const p = plan(0, (h) => {
      h.geschosse[0].umriss = [[0, 0], [4.6, 0], [10, 0], [10, 8], [0, 8]]
    })
    expect(chain(p, 'south')).toEqual([0, 4.15, 5.15, 7.15, 8.65, 10].map((v) => expect.closeTo(v, 6)))
  })
  it('leave out openings in slanted walls', () => {
    const p = plan(0, (h) => Object.assign(h.geschosse[0], {
      umriss: [[0, 0], [8, 0], [10, 2], [10, 8], [0, 8]],
      waende: [{ id: 'schraeg', von: [8, 0.2], bis: [9.8, 2], staerke: 0.3 }],
      oeffnungen: [{ id: 'f', wand: 'schraeg', art: 'fenster', abstand: 1, breite: 1, hoehe: 2 }],
    }))
    expect(chain(p, 'south')).toEqual([0, 8, 10])
    expect(chain(p, 'east')).toEqual([0, 2, 8])
  })
  it('leave out inner walls', () => {
    const p = plan(0, (h) => {
      noOpenings(h)
      h.geschosse[0].waende.push({ id: 'innen', von: [0.3, 4], bis: [9.7, 4], staerke: 0.1 })
      h.geschosse[0].oeffnungen.push({ id: 'd', wand: 'innen', art: 'tuer', abstand: 1, breite: 1, hoehe: 2 })
    })
    expect(chain(p, 'south')).toEqual([0, 10])
  })
})

it('knows north in the drawing, and the box of the storey', () => {
  const north = (drehung: number) => plan(0, (h) => (h.lage.drehung = drehung)).north.map((v) => Number(v.toFixed(6)) + 0)
  expect(north(0)).toEqual([0, 1])
  // The house turned by 90° counterclockwise: its x axis points north.
  expect(north(90)).toEqual([1, 0])
  expect(north(-90)).toEqual([-1, 0])
  expect(plan(0, (h) => (h.geschosse[0].umriss = [[-2, 1], [10, 1], [10, 8], [-2, 8]])).box).toEqual({ minX: -2, maxX: 10, minY: 1, maxY: 8 })
})

describe('a storey under a roof with a dormer', () => {
  const dormer = { id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.1, wandstaerke: 0.2 }
  const pane = { id: 'blick', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 1, bruestung: 0.9 }
  const attic = (openings: object[], change: (h: any) => void = () => {}) => plan(1, (h) => {
    h.dach.gauben = [dormer]
    h.geschosse[1].oeffnungen = openings
    change(h)
  })
  it('keeps its rooms open', () => {
    // Knee wall of 1 m: at the cut the roof has just begun, so the ring of walls is whole; the dormer's front and cheeks are above the roof there.
    expect(area(plan(1).walls)).toBeCloseTo(10.44, 4)
    expect(plan(1).walls).toHaveLength(2)
  })
  it('shows the raised outer wall and the cheeks of a dormer that rises from it', () => {
    const low = (h: any) => {
      h.dach.kniestock = 0.5
      if (h.dach.gauben) h.dach.gauben = [{ ...dormer, zurueck: 0 }]
    }
    // The roof is 1 m high at 0.866 m. Outer wall of 4 × 0.3 m, cheeks from its inner face to there.
    expect(area(attic([], low).walls) - area(plan(1, low).walls)).toBeCloseTo(4 * 0.3 + 2 * 0.2 * (Math.sqrt(3) / 2 - 0.3), 3)
  })
  it.each([false, true])('shows the walls of the dormer where the roof is lower than the cut, with a gap for its window, front on the floor: %s', (bis_boden) => {
    const low = (h: any) => {
      h.dach.kniestock = 0
      h.dach.gauben?.forEach((g: any) => (g.bis_boden = bis_boden))
    }
    // The roof is 1 m high at 1.732 m. Front of 4 × 0.2 m at 0.5 m, cheeks from 0.7 m to there.
    const solid = area(attic([], low).walls) - area(plan(1, low).walls)
    expect(solid).toBeCloseTo(4 * 0.2 + 2 * 0.2 * (Math.sqrt(3) - 0.7), 3)
    const open = attic([pane], low)
    expect(solid - (area(open.walls) - area(plan(1, low).walls))).toBeCloseTo(2 * 0.2, 3)
    expect(open.openings.find((o) => o.id === 'blick')).toMatchObject({ ends: [[expect.closeTo(4), expect.closeTo(0.6)], [expect.closeTo(6), expect.closeTo(0.6)]], cut: true })
  })
  it('draws a stair with a landing as flights with equal steps', () => {
    const { stairs, rooms } = plan(0, (h) => {
      h.geschosse[0].raeume = [room('eck', [[4, 3.5], [7, 3.5], [7, 6.5], [4, 6.5]])]
      Object.assign(h.geschosse[0].treppen[0], { von: [2, 6], bis: [4, 6], steigungen: 8, podeste: [{ umriss: [[4, 4.5], [5, 4.5], [5, 6.5], [4, 6.5]], von: [4, 5], bis: [2, 5], steigungen: 8 }] })
    })
    expect(stairs.map((s) => [s.id, s.steps, s.landing?.length ?? 0])).toEqual([['treppe', 8, 0], ['treppe', 8, 4]])
    // Room of 3 × 3 m with the landing in one corner: the largest free circle has a radius of 1 m.
    expect(rooms[0]!.radius).toBeCloseTo(1, 1)
    expect(rooms[0]!.at[0]).toBeCloseTo(6, 1)
    for (const s of stairs) expect([s.rise, s.run]).toEqual([expect.closeTo(3 / 16), expect.closeTo(0.25)])
  })
})
