import { describe, expect, it } from 'vitest'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { placeName } from './place.ts'
import { createWorld, startPose, type Position, type World } from './walk.ts'

function world(change?: (h: any, p: any) => void, withHouse = true): World {
  const rawHouse = testHouse()
  const rawPlot = testPlot()
  change?.(rawHouse, rawPlot)
  const house = parseHouse(JSON.stringify(rawHouse))
  const plot = parsePlot(JSON.stringify(rawPlot))
  if (!house.ok) throw new Error(house.errors.join())
  if (!plot.ok) throw new Error(plot.errors.join())
  return createWorld(plot.value, withHouse ? house.value : null)
}

/** Walks in a straight line in short steps, like the view does. */
function walk(w: World, from: Position, to: [number, number]): Position {
  let at = from
  const steps = 200
  for (let i = 0; i < steps; i++) at = w.move(at, [(to[0] - from.x) / steps, (to[1] - from.y) / steps])
  return at
}

describe('ground', () => {
  it('carries the walker outside', () => {
    expect(walk(world(), { x: 5, y: -5, feet: 99.7 }, [8, -8])).toMatchObject({ feet: expect.closeTo(99.7) })
  })
  it('leads through the door onto the finished floor', () => {
    const at = walk(world(), { x: 4.65, y: -2, feet: 99.7 }, [4.65, 3])
    expect(at.y).toBeCloseTo(3)
    expect(at.feet).toBeCloseTo(100)
  })
  it('does not fill rooms when the house sits deep in the slope', () => {
    const w = world((h) => (h.lage.ok_eg_nn = 98.5))
    expect(w.settle({ x: 5, y: 4, feet: 98.5 }).feet).toBeCloseTo(98.5)
    // The door opens against 1.2 m of soil.
    expect(walk(w, { x: 4.65, y: 3, feet: 98.5 }, [4.65, -2]).y).toBeGreaterThan(-0.3)
  })
  it('blocks at the plinth when the house stands high', () => {
    const w = world((h) => (h.lage.ok_eg_nn = 101))
    const at = walk(w, { x: 4.65, y: -2, feet: 99.7 }, [4.65, 3])
    expect(at.y).toBeLessThan(0)
    expect(at.feet).toBeCloseTo(99.7)
  })
  it.each([[100.25, 3, 100.25], [100.35, 0, 99.7]])('door sill at %d m', (level, reaches, feet) => {
    const at = walk(world((h) => (h.lage.ok_eg_nn = level)), { x: 4.65, y: -2, feet: 99.7 }, [4.65, 3])
    expect(at.feet).toBeCloseTo(feet)
    if (reaches) expect(at.y).toBeCloseTo(reaches)
    else expect(at.y).toBeLessThan(0)
  })
  it('blocks at the plinth even where a wall is missing', () => {
    const w = world((h) => {
      h.lage.ok_eg_nn = 101
      h.geschosse[0].waende.shift()
      h.geschosse[0].oeffnungen = []
    })
    expect(walk(w, { x: 5, y: -2, feet: 99.7 }, [5, 3]).y).toBeLessThan(0)
  })
  it('ends at the edge of a high terrace, which can be left downwards', () => {
    const w = world((h) => {
      h.lage.ok_eg_nn = 101
      h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[3, -3], [7, -3], [7, 0], [3, 0]], hoehe_ok: 0 }] }
    })
    const at = walk(w, { x: 5, y: -6, feet: 99.7 }, [5, -1])
    expect(at.y).toBeLessThan(-3)
    expect(at.feet).toBeCloseTo(99.7)
    expect(walk(w, { x: 5, y: -1, feet: 101 }, [5, -6])).toMatchObject({ y: expect.closeTo(-6), feet: expect.closeTo(99.7) })
  })
  it('stays under an upper storey that sticks out', () => {
    const w = world((h) => (h.geschosse[1].umriss = [[0, -2], [10, -2], [10, 8], [0, 8]]))
    expect(walk(w, { x: 5, y: -5, feet: 99.7 }, [5, -1])).toMatchObject({ y: expect.closeTo(-1), feet: expect.closeTo(99.7) })
    expect(w.pits[1]!.below).toBeCloseTo(102.7)
  })
  it('is reached by outside stairs and terraces', () => {
    const w = world((h) => {
      h.lage.ok_eg_nn = 101
      h.aussen = {
        terrassen: [{ id: 't', name: 'Podest', umriss: [[3.5, -1.5], [6, -1.5], [6, 0], [3.5, 0]], hoehe_ok: -0.02 }],
        treppen: [{ id: 'at', von: [4.65, -4], bis: [4.65, -1.5], breite: 1.2, steigungen: 8, hoehe_von: -1.3, hoehe_bis: -0.02 }],
      }
    })
    const at = walk(w, { x: 4.65, y: -5, feet: 99.7 }, [4.65, 3])
    expect(at.y).toBeCloseTo(3)
    expect(at.feet).toBeCloseTo(101)
  })
})

describe('obstacles', () => {
  it('stop at a closed wall', () => {
    expect(walk(world(), { x: 2, y: -2, feet: 99.7 }, [2, 3]).y).toBeLessThan(0)
  })
  it('stop at a window reaching the floor', () => {
    expect(walk(world(), { x: 7.9, y: -2, feet: 99.7 }, [7.9, 3]).y).toBeLessThan(0)
  })
  it('stop at a neighbour', () => {
    expect(walk(world(), { x: 15, y: 2.5, feet: 99.7 }, [22, 2.5]).x).toBeLessThan(20)
  })
  it('let the walker slide along a wall', () => {
    const at = walk(world(), { x: 5, y: 2, feet: 100 }, [8, -1])
    expect(at.x).toBeGreaterThan(7)
    expect(at.y).toBeGreaterThan(0.3)
  })
  it('turn with the house', () => {
    const w = world((h) => (h.lage.drehung = 90))
    // The south wall now looks east, at x = 0; the house reaches to x = -8.
    expect(walk(w, { x: 3, y: 2, feet: 99.7 }, [-3, 2]).x).toBeGreaterThan(0)
    expect(walk(w, { x: 3, y: 4.65, feet: 99.7 }, [-3, 4.65]).x).toBeCloseTo(-3)
  })
  it('do not trap a walker on whom a wall was placed', () => {
    const at = walk(world(), { x: 2, y: 0.15, feet: 100 }, [2, 2])
    expect(at.y).toBeGreaterThan(1.5)
  })
})

describe('stairs', () => {
  it('lead up to the attic and down again', () => {
    const w = world()
    const up = walk(w, { x: 1.5, y: 6, feet: 100 }, [7, 6])
    expect(up).toMatchObject({ x: expect.closeTo(7), feet: expect.closeTo(103) })
    const down = walk(w, up, [1.5, 6])
    expect(down.feet).toBeCloseTo(100)
  })
  it('do not lift someone walking past them', () => {
    expect(walk(world(), { x: 5, y: 3, feet: 100 }, [5, 7.2]).feet).toBeCloseTo(100)
  })
})

describe('after a change', () => {
  it('puts the walker on the closest floor', () => {
    expect(world((h) => (h.lage.ok_eg_nn = 101)).settle({ x: 5, y: 3, feet: 100 }).feet).toBeCloseTo(101)
    expect(world().settle({ x: 8, y: 3, feet: 103.2 }).feet).toBeCloseTo(103)
    expect(world(undefined, false).settle({ x: 5, y: 3, feet: 103 }).feet).toBeCloseTo(99.7)
  })
})

describe('start', () => {
  it('is outside, facing the front door', () => {
    const pose = startPose(world())
    expect(pose.y).toBeLessThan(-1)
    expect(pose.x).toBeCloseTo(4.65)
    expect(pose.feet).toBeCloseTo(99.7)
    expect(pose.heading).toBeCloseTo(90)
  })
  it('avoids standing inside a neighbour', () => {
    const w = world((_, p) => p.nachbargebaeude.push({ name: 'N', grundriss: [[0, -9], [10, -9], [10, -3], [0, -3]], hoehe_m: 5 }))
    expect(w.blocked(startPose(w))).toBe(false)
  })
  it('works without a house', () => {
    const pose = startPose(world(undefined, false))
    expect(pose).toMatchObject({ x: expect.closeTo(5), y: expect.closeTo(5), feet: expect.closeTo(99.7) })
  })
  it('prefers the entrance level to a cellar door', () => {
    const w = world((h) => {
      const [ground] = h.geschosse
      h.geschosse.unshift({
        id: 'kg', name: 'Keller', hoehe_ok: -2.8, deckenstaerke: 0.3, umriss: ground.umriss,
        waende: [{ id: 'kg-n', von: [9.85, 7.85], bis: [0.15, 7.85], staerke: 0.3 }],
        oeffnungen: [{ id: 'kellertuer', wand: 'kg-n', art: 'tuer', abstand: 4, breite: 1, hoehe: 2 }],
      })
    })
    expect(startPose(w).y).toBeLessThan(0)
  })
})

describe('neighbours', () => {
  it('stand on the lowest ground and rise from the highest', () => {
    const w = world((_, p) => {
      p.gelaende_hoehenpunkte = [[-20, -20, 100], [30, -20, 105], [30, 30, 105], [-20, 30, 100]]
      p.nachbargebaeude[0].hoehe_m = 6
      p.nachbargebaeude[0].hoehe_geschaetzt = true
    })
    const [n] = w.neighbours
    expect(n!.base).toBeCloseTo(104)
    expect(n!.ground).toBeCloseTo(104.5)
    expect(n!.top).toBeCloseTo(104.5 + 6)
    expect(n!.certainty).toBe('estimated')
  })
  it('mark a surveyed height as known', () => {
    expect(world((_, p) => (p.nachbargebaeude[0].hoehe_m = 6)).neighbours[0]!.certainty).toBe('known')
  })
  it('mark an unknown height', () => {
    expect(world().neighbours[0]).toMatchObject({ certainty: 'unknown', top: expect.closeTo(102.7) })
  })
})

describe('name of the place', () => {
  const rooms = (h: any) => (h.geschosse[0].raeume = [{ id: 'k', name: 'Küche', umriss: [[0.3, 0.3], [5, 0.3], [5, 5], [0.3, 5]] }])
  it.each<[string, [number, number, number], string | null]>([
    ['outside', [5, -3, 99.7], null],
    ['in a room', [2, 2, 100], 'Erdgeschoss, Küche'],
    ['in a storey without room', [8, 2, 100], 'Erdgeschoss'],
    ['half-way up the stair', [4, 6, 101.5], 'Erdgeschoss'],
    ['in the attic', [2, 2, 103], 'Dachgeschoss'],
  ])('%s', (_, [x, y, feet], name) => expect(placeName(world(rooms), { x, y, feet })).toBe(name))
  it('turns with the house', () => {
    const w = world((h) => (rooms(h), (h.lage.drehung = 90)))
    expect(placeName(w, { x: -2, y: 2, feet: 100 })).toBe('Erdgeschoss, Küche')
    expect(placeName(w, { x: 2, y: 2, feet: 100 })).toBeNull()
  })
  it('is empty without a house', () => expect(placeName(world(undefined, false), { x: 2, y: 2, feet: 100 })).toBeNull())
})

it('puts the label of a neighbour on the edge that faces the plot', () => {
  // The plot's middle is (5, 5); the neighbour's west side runs from (20, 0) to (20, 12).
  const w = world((_, p) => (p.nachbargebaeude[0].grundriss = [[20, 0], [25, 0], [25, 12], [20, 12]]))
  expect(w.neighbours[0]!.front).toEqual([20, expect.closeTo(5)])
})
