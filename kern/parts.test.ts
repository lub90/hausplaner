import { describe, expect, it } from 'vitest'
import { hints } from './hints.ts'
import { landings, slabs, stairRuns, wallShapes } from './house.ts'
import { placeName } from './place.ts'
import type { Vec2 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld, startPose, type Position, type World } from './walk.ts'

type Change = (h: any, p: any) => void
function parse(...changes: Change[]) {
  const [h, p] = [testHouse(), testPlot()]
  for (const change of changes) change(h, p)
  return { house: parseHouse(JSON.stringify(h)), plot: parsePlot(JSON.stringify(p)) }
}
function world(...changes: Change[]): World {
  const { house, plot } = parse(...changes)
  if (!house.ok || !plot.ok) throw new Error(JSON.stringify([house, plot]))
  return createWorld(plot.value, house.value)
}
const errors = (...changes: Change[]) => {
  const { house } = parse(...changes)
  return house.ok ? '' : house.errors.join('\n')
}
function walk(w: World, from: Position, ...to: Vec2[]): Position {
  let at = from
  for (const [x, y] of to) {
    const start = at
    for (let i = 0; i < 200; i++) at = w.move(at, [(x - start.x) / 200, (y - start.y) / 200])
  }
  return at
}
const near = (x: number, y: number, feet: number) => ({ x: expect.closeTo(x, 1), y: expect.closeTo(y, 1), feet: expect.closeTo(feet) })

// Up along x at y = 6, landing at x 4 to 5, back at y = 4.9.
const turned: Change = (h) => {
  h.geschosse[0].treppen = [{
    id: 'treppe', von: [2, 6], bis: [4, 6], breite: 1, steigungen: 8, nach: 'dg',
    podeste: [{ umriss: [[4, 4.4], [5, 4.4], [5, 6.5], [4, 6.5]], von: [4, 4.9], bis: [2, 4.9], steigungen: 8 }],
  }]
}

describe('stair with a landing', () => {
  it('rises evenly over both flights', () => {
    const h = world(turned).house!
    expect(stairRuns(h)).toMatchObject([
      { von: [2, 6], bottom: 0, top: expect.closeTo(1.5), steps: 8, width: 1 },
      { von: [4, 4.9], bottom: expect.closeTo(1.5), top: expect.closeTo(3), steps: 8, width: 1 },
    ])
    expect(landings(h)).toMatchObject([{ height: expect.closeTo(1.5) }])
  })
  it('shares the height by steps, not by flights', () => {
    const h = world(turned, (r) => (r.geschosse[0].treppen[0].podeste[0].steigungen = 4)).house!
    expect(stairRuns(h).map((s) => s.top)).toEqual([expect.closeTo(2), expect.closeTo(3)])
  })
  it('goes on evenly over a second landing', () => {
    // 4 steps along x, 4 along y, 8 back: 0.75 m, 0.75 m and 1.5 m high.
    const w = world((h) => (h.geschosse[0].treppen = [{
      id: 'treppe', von: [2, 2], bis: [4, 2], breite: 1, steigungen: 4, nach: 'dg',
      podeste: [
        { umriss: [[4, 1.5], [5, 1.5], [5, 2.5], [4, 2.5]], von: [4.5, 2.5], bis: [4.5, 4.5], steigungen: 4 },
        { umriss: [[4, 4.5], [5, 4.5], [5, 5.5], [4, 5.5]], von: [4, 5], bis: [2, 5], steigungen: 8 },
      ],
    }]))
    expect(stairRuns(w.house!).map((s) => [s.bottom, s.top])).toEqual([[0, 0.75], [0.75, 1.5], [1.5, 3]].map((p) => p.map((v) => expect.closeTo(v))))
    expect(landings(w.house!).map((l) => l.height)).toEqual([expect.closeTo(0.75), expect.closeTo(1.5)])
    const up = walk(w, { x: 1.4, y: 2, feet: 100 }, [4.5, 2], [4.5, 5], [1.4, 5])
    expect(up).toEqual(near(1.4, 5, 103))
    expect(walk(w, up, [4.5, 5], [4.5, 2], [1.4, 2])).toEqual(near(1.4, 2, 100))
  })
  it('leaves one hole around everything in the slab above', () => {
    const [hole, ...more] = slabs(world(turned).house!)[1]!.holes
    expect(more).toEqual([])
    expect([Math.min(...hole!.map((p) => p[0])), Math.max(...hole!.map((p) => p[0]))]).toEqual([expect.closeTo(2), expect.closeTo(5)])
    expect([Math.min(...hole!.map((p) => p[1])), Math.max(...hole!.map((p) => p[1]))]).toEqual([expect.closeTo(4.4), expect.closeTo(6.5)])
  })
  it('leads up around the corner and down again', () => {
    const w = world(turned)
    const up = walk(w, { x: 1.4, y: 6, feet: 100 }, [4.5, 6], [4.5, 4.9], [1.4, 4.9])
    expect(up).toEqual(near(1.4, 4.9, 103))
    expect(walk(w, up, [4.5, 4.9], [4.5, 6], [1.4, 6])).toEqual(near(1.4, 6, 100))
  })
  it.each<[string, Change, RegExp]>([
    ['a landing without area', (h) => (h.geschosse[0].treppen[0].podeste[0].umriss = [[0, 0], [1, 0], [2, 0]]), /„treppe“ hat keine Fläche/],
    ['a second flight without length', (h) => (h.geschosse[0].treppen[0].podeste[0].bis = [4, 4.9]), /Treppe „treppe“ hat keine Länge/],
  ])('refuses %s', (_, change, message) => expect(errors(turned, change)).toMatch(message))
  it.each<[string, Change, RegExp]>([
    ['a wall on the landing', (h) => h.geschosse[0].waende.push({ id: 'quer', von: [4.5, 0.3], bis: [4.5, 7.7], staerke: 0.1 }), /„quer“.*„treppe“/],
    ['a wall across the second flight', (h) => h.geschosse[0].waende.push({ id: 'quer', von: [3, 0.3], bis: [3, 5.2], staerke: 0.1 }), /„quer“.*„treppe“/],
    ['a last flight at an angle', (h) => (h.geschosse[0].treppen[0].podeste[0].bis = [2.2, 4.4]), /„treppe“.*letzte Lauf.*schräg/],
    ['a wall behind the top', (h) => h.geschosse[1].waende.push({ id: 'eng', von: [1.7, 0.3], bis: [1.7, 7.7], staerke: 0.1 }), /„treppe“ oben.*0,25 m/],
  ])('mentions %s', (_, change, message) => expect(hints(world(turned, change)).join('\n')).toMatch(message))
  it('has nothing to say about a wall between the flights', () => {
    const between: Change = (h) => h.geschosse[0].waende.push({ id: 'mitte', von: [2, 5.45], bis: [4, 5.45], staerke: 0.08 })
    expect(hints(world(turned, between)).join('\n')).toBe('')
  })
})

// A garage at the west side: open to the north, a door to the house in its east wall, a passage to the south.
const garage: Change = (h) => {
  h.geschosse[0].oeffnungen.push({ id: 'seitentuer', wand: 'eg-w', art: 'tuer', abstand: 3, breite: 0.9, hoehe: 2 })
  h.aussen = {
    nebengebaeude: [{
      id: 'garage', name: 'Garage', umriss: [[-4, 1], [0, 1], [0, 7], [-4, 7]], hoehe_ok: -0.2, hoehe: 2.4,
      waende: [
        { id: 'g-w', von: [-3.9, 1], bis: [-3.9, 7], staerke: 0.2 },
        { id: 'g-s', von: [-3.8, 1.1], bis: [0, 1.1], staerke: 0.2 },
      ],
      oeffnungen: [{ id: 'g-tuer', wand: 'g-s', art: 'durchgang', abstand: 1, breite: 1, hoehe: 2 }],
    }],
  }
}
const carport: Change = (h) =>
  (h.aussen = {
    nebengebaeude: [{ id: 'carport', name: 'Carport', umriss: [[-4, 1], [0, 1], [0, 7], [-4, 7]], hoehe_ok: -0.2, hoehe: 2.4, stuetzen: [{ id: 'st', ort: [-2, 4], breite: 0.2 }] }],
  })

describe('garage and carport', () => {
  it('can be walked through from end to end', () => {
    const at = walk(world(garage), { x: -2.3, y: 9, feet: 99.7 }, [-2.3, 4])
    expect(at).toEqual(near(-2.3, 4, 99.8))
    expect(walk(world(garage), at, [-2.3, -2])).toEqual(near(-2.3, -2, 99.7))
  })
  it('lead into the house', () => {
    expect(walk(world(garage), { x: -2, y: 4.4, feet: 99.8 }, [2, 4.4])).toEqual(near(2, 4.4, 100))
  })
  it('have walls that stop', () => {
    expect(walk(world(garage), { x: -6, y: 4, feet: 99.7 }, [-2, 4]).x).toBeLessThan(-4)
  })
  it('walls are as high as the clear height', () => {
    const wall = wallShapes(world(garage).house!).find((w) => w.wall.id === 'g-w')!
    expect(wall.top.map((p) => p[1])).toEqual([2.4, 2.4])
  })
  it('stand on their own floor where the ground is higher', () => {
    const w = world(garage, (h) => (h.aussen.nebengebaeude[0].hoehe_ok = -0.6))
    expect(w.settle({ x: -2, y: 4, feet: 99.4 }).feet).toBeCloseTo(99.4)
  })
  it('have posts that stop, and open sides', () => {
    const w = world(carport)
    expect(w.blocked({ x: -2, y: 4, feet: 99.8 })).toBe(true)
    expect(w.blocked({ x: -2, y: 4.35, feet: 99.8 })).toBe(false)
    expect(w.blocked({ x: -2, y: 4.3, feet: 99.8 })).toBe(true)
    expect(walk(w, { x: -6, y: 2, feet: 99.7 }, [-1, 2])).toEqual(near(-1, 2, 99.8))
  })
  it('stop a walker under a roof that is too low', () => {
    const w = world(carport, (h) => (h.aussen.nebengebaeude[0].hoehe = 1.5))
    expect(walk(w, { x: -6, y: 2, feet: 99.7 }, [-1, 2]).x).toBeLessThanOrEqual(-4)
  })
  it('do not stop someone above their roof', () => {
    const w = world(carport)
    expect(w.blocked({ x: -2, y: 4, feet: 102.5 })).toBe(false)
    expect(w.blocked({ x: -2, y: 2, feet: 102 })).toBe(false)
    expect(placeName(w, { x: -2, y: 2, feet: 102.5 })).toBeNull()
  })
  it('tell their name', () => {
    expect(placeName(world(garage), { x: -2, y: 4, feet: 99.8 })).toBe('Garage')
    expect(placeName(world(garage), { x: -2, y: 9, feet: 99.7 })).toBeNull()
  })
  it('do not change where the walk starts', () => {
    expect(startPose(world(garage))).toEqual(startPose(world()))
  })
  it.each<[string, (g: any, h: any) => void, RegExp]>([
    ['without area', (g) => (g.umriss = [[0, 0], [1, 0], [2, 0]]), /„garage“ hat keine Fläche/],
    ['with a wall without length', (g) => (g.waende[0].bis = [-3.9, 1]), /„g-w“ hat keine Länge/],
    ['with an opening above the wall', (g) => (g.oeffnungen[0].hoehe = 2.5), /„g-tuer“ ist höher/],
    ['with an opening in a wall of the house', (g) => (g.oeffnungen[0].wand = 'eg-w'), /Wand „eg-w“ gibt es/],
    ['with an id of the house', (g) => (g.waende[0].id = 'eg-w'), /„eg-w“ kommt mehrfach/],
    ['with a post of the same id', (g) => (g.stuetzen = [{ id: 'g-w', ort: [0, 0] }]), /„g-w“ kommt mehrfach/],
  ])('are refused %s', (_, change, message) => expect(errors(garage, (h) => change(h.aussen.nebengebaeude[0], h))).toMatch(message))
})

describe('head room', () => {
  // The underside rises by 1 m per metre from the outer face, starting at the floor.
  const steep: Change = (h) => Object.assign(h.dach, { neigung: 45, kniestock: 0 })
  it('ends the way at 1 m, even above a low outer wall', () => {
    const at = walk(world(steep), { x: 8, y: 3, feet: 103 }, [8, -2])
    expect(at.y).toBeGreaterThanOrEqual(1)
    expect(at.y).toBeLessThan(1.05)
    expect(at.feet).toBeCloseTo(103)
  })
  it('goes on in a dormer', () => {
    const w = world(steep, (h) => (h.dach.gauben = [{ id: 'g', seite: 'klein', abstand: 6, breite: 3, zurueck: 0.4, hoehe: 2.5, bis_boden: true }]))
    const at = walk(w, { x: 7.5, y: 3, feet: 103 }, [7.5, -2])
    // Front from 0.4 to 0.6 m, body 0.22 m.
    expect(at.y).toBeGreaterThan(0.82)
    expect(at.y).toBeLessThan(0.95)
  })
  it('goes on bent over under a front that hangs on the roof', () => {
    const w = world(steep, (h) => (h.dach.gauben = [{ id: 'g', seite: 'klein', abstand: 6, breite: 3, zurueck: 1.4, hoehe: 2.5 }]))
    expect(walk(w, { x: 7.5, y: 3, feet: 103 }, [7.5, 1.1]).y).toBeCloseTo(1.1)
  })
  it('counts on the last steps of the stair already', () => {
    expect(world(steep).ceiling({ x: 8, y: 1.5, feet: 102.5 })).toBeCloseTo(104.5)
    expect(world(steep).ceiling({ x: 8, y: 1.5, feet: 102.3 })).toBe(Infinity)
  })
  it('lets nobody start at a door in a dormer', () => {
    const w = world(steep, (h) => {
      h.geschosse[0].oeffnungen = []
      h.dach.gauben = [{ id: 'g', seite: 'klein', abstand: 6, breite: 3, zurueck: 0.4, hoehe: 2.5, bis_boden: true }]
      h.geschosse[1].oeffnungen = [{ id: 'balkon', wand: 'g', art: 'tuer', abstand: 1, breite: 1, hoehe: 2.1 }]
    })
    expect(startPose(w)).toMatchObject({ x: expect.closeTo(5), y: expect.closeTo(5) })
  })
  it('tells the ceiling for the eyes', () => {
    const w = world(steep)
    expect(w.ceiling({ x: 8, y: 1.5, feet: 103 })).toBeCloseTo(104.5)
    expect(w.ceiling({ x: 8, y: -5, feet: 99.7 })).toBe(Infinity)
    expect(w.ceiling({ x: 8, y: 1.5, feet: 100 })).toBe(Infinity)
    expect(world((h) => (h.dach = null)).ceiling({ x: 8, y: 1.5, feet: 103 })).toBe(Infinity)
  })
})

describe('basement', () => {
  // The ground outside is 0.3 m below the ground floor; the storey is 2.45 m high under a slab of 0.4 m.
  const cellar = (bruestung: number, wand = 'ug-s'): Change => (h) => {
    const { umriss } = h.geschosse[0]
    h.geschosse.unshift({
      id: 'ug', name: 'Untergeschoss', hoehe_ok: -2.85, deckenstaerke: 0.45, umriss,
      waende: [
        { id: 'ug-s', von: [0.15, 0.15], bis: [9.85, 0.15], staerke: 0.3 }, { id: 'ug-o', von: [9.85, 0.15], bis: [9.85, 7.85], staerke: 0.3 },
        { id: 'ug-n', von: [9.85, 7.85], bis: [0.15, 7.85], staerke: 0.3 }, { id: 'ug-w', von: [0.15, 7.85], bis: [0.15, 0.15], staerke: 0.3 },
        { id: 'ug-innen', von: [6, 0.3], bis: [6, 4], staerke: 0.1 },
      ],
      oeffnungen: [{ id: 'kf', wand, art: 'fenster', abstand: 1, breite: 1, hoehe: 0.4, bruestung }],
      treppen: [{ ...h.geschosse[0].treppen[0], id: 'kellertreppe', nach: 'eg' }],
    })
  }
  it('is reached by a stair below the other one', () => {
    const w = world(turned, cellar(2))
    const up = walk(w, { x: 1.4, y: 6, feet: 97.15 }, [4.5, 6], [4.5, 4.9], [1.4, 4.9])
    expect(up).toEqual(near(1.4, 4.9, 100))
    expect(placeName(w, up)).toBe('Erdgeschoss')
    // From the hall down again, not up the flight above.
    expect(walk(w, up, [4.5, 4.9], [4.5, 6], [1.4, 6])).toEqual(near(1.4, 6, 97.15))
    expect(walk(w, up, [1.4, 6], [4.5, 6])).toEqual(near(4.5, 6, 101.5))
  })
  it('mentions a window in the soil', () => {
    expect(hints(world(cellar(1.5))).join('\n')).toMatch(/„kf“.*1,05 m unter dem Gelände/)
    // Soil at 2.55 m above the basement floor, a little under the sill is fine.
    expect(hints(world(cellar(1.5, 'ug-innen'))).join('\n')).toBe('')
  })
  it('accepts a window above the ground, but not one behind a terrace', () => {
    const lower: Change = (_, p) => p.gelaende_hoehenpunkte.forEach((q: number[]) => (q[2] = 98.9))
    expect(hints(world(cellar(2), lower)).join('\n')).not.toMatch(/„kf“/)
    const terrace: Change = (h) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[0, -2], [10, -2], [10, 0], [0, 0]], hoehe_ok: 0 }] })
    expect(hints(world(cellar(2), lower, terrace)).join('\n')).toMatch(/„kf“.*0,85 m unter/)
    // A sunken terrace replaces the ground.
    const sunken: Change = (h) => (terrace(h, null), (h.aussen.terrassen[0].hoehe_ok = -2.9))
    expect(hints(world(cellar(1), sunken)).join('\n')).not.toMatch(/„kf“/)
  })
})
