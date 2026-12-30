import { describe, expect, it } from 'vitest'
import { FURNITURE, furnitureBoxes, furnitureOutline } from './furniture.ts'
import { hints } from './hints.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

const piece = (change: object = {}) => ({ id: 'm', name: 'Schrank', art: 'block', ort: [5, 3], breite: 2, tiefe: 0.6, hoehe: 2, ...change })
function world(moebel: object[], level = 0, change: (h: any) => void = () => {}) {
  const raw: any = testHouse()
  raw.geschosse[level].moebel = moebel
  change(raw)
  const [house, plot] = [parseHouse(JSON.stringify(raw)), parsePlot(JSON.stringify(testPlot()))]
  if (!house.ok || !plot.ok) throw new Error(JSON.stringify([house, plot]))
  return createWorld(plot.value, house.value)
}
const read = (change: object = {}) => world([piece(change)]).house!.geschosse[0]!.moebel[0]!

describe('outline', () => {
  it('has the real size around the middle, turned counterclockwise', () => {
    expect(furnitureOutline(read())).toEqual([[4, 2.7], [6, 2.7], [6, 3.3], [4, 3.3]].map((p) => p.map((v) => expect.closeTo(v, 9))))
    // The first corner, front left, turns from the lower left to the lower right.
    expect(furnitureOutline(read({ drehung: 90 }))[0]).toEqual([expect.closeTo(5.3, 9), expect.closeTo(2, 9)])
  })
})

describe('shape', () => {
  it.each(FURNITURE)('of %s fills exactly its width, depth and height', (art) => {
    for (const [breite, tiefe, hoehe] of [[1.6, 0.9, 0.75], [0.05, 0.04, 0.03], [3, 2.2, 2.6]]) {
      const boxes = furnitureBoxes(read({ art, breite, tiefe, hoehe, unterkante: 0.4 }))
      const side = (i: number) => [Math.min(...boxes.map((b) => b.min[i]!)), Math.max(...boxes.map((b) => b.max[i]!))]
      expect(side(0)).toEqual([expect.closeTo(-breite! / 2, 9), expect.closeTo(breite! / 2, 9)])
      expect(side(1)).toEqual([expect.closeTo(-tiefe! / 2, 9), expect.closeTo(tiefe! / 2, 9)])
      expect(side(2)).toEqual([expect.closeTo(0.4, 9), expect.closeTo(0.4 + hoehe!, 9)])
      for (const b of boxes) for (const i of [0, 1, 2]) expect(b.max[i]!).toBeGreaterThan(b.min[i]!)
    }
  })
  it('has its back at +y', () => {
    for (const art of ['stuhl', 'sofa', 'bett']) {
      const boxes = furnitureBoxes(read({ art, breite: 0.9, tiefe: 1, hoehe: 0.9 }))
      const highest = boxes.filter((b) => Math.abs(b.max[2] - 0.9) < 1e-9)
      expect(highest.length).toBeGreaterThan(0)
      for (const b of highest) expect(b.min[1]).toBeGreaterThan(0)
    }
  })
  it('of a table leaves room for the legs', () => {
    const boxes = furnitureBoxes(read({ art: 'tisch', breite: 1.6, tiefe: 0.9, hoehe: 0.75 }))
    expect(boxes.some((b) => b.min[0] < 0 && b.max[0] > 0 && b.min[2] < 0.65)).toBe(false)
  })
})

describe('walking', () => {
  const crosses = (change: object) => {
    const w = world([piece(change)])
    return w.move({ x: 5, y: 1, feet: 100 }, [0, 4]).y > 4.5
  }
  it('is blocked by furniture', () => {
    expect(crosses({})).toBe(false)
    expect(crosses({ ort: [8, 3] })).toBe(true)
    expect(crosses({ breite: 0.6, tiefe: 4, ort: [6.1, 3] })).toBe(true)
    expect(crosses({ breite: 0.6, tiefe: 4, ort: [6.1, 3], drehung: 90 })).toBe(false)
  })
  it('keeps the same distance from it as from a wall', () => {
    const w = world([piece({ ort: [8, 3] })])
    // Its front is at y = 2.7, its left end at x = 7; 0.22 m is half a body.
    expect(w.move({ x: 8, y: 1, feet: 100 }, [0, 4]).y).toBeCloseTo(2.7 - 0.22, 1)
    expect([w.blocked({ x: 6.8, y: 3, feet: 100 }), w.blocked({ x: 6.75, y: 3, feet: 100 })]).toEqual([true, false])
  })
  it('goes over a carpet and below a high cupboard, but not below a low one', () => {
    expect(crosses({ hoehe: 0.02 })).toBe(true)
    expect(crosses({ unterkante: 1.8, hoehe: 0.6 })).toBe(true)
    expect(crosses({ unterkante: 1.6, hoehe: 0.6 })).toBe(false)
  })
  it('is blocked only on the storey of the furniture', () => {
    const w = world([piece()], 1)
    expect(w.move({ x: 5, y: 1, feet: 100 }, [0, 4]).y).toBeGreaterThan(4.5)
    expect(w.move({ x: 5, y: 1, feet: 103 }, [0, 4]).y).toBeLessThan(2.7)
  })
  it('gets out again when furniture is placed on the viewer', () => {
    expect(world([piece()]).move({ x: 5, y: 3, feet: 100 }, [0, -2]).y).toBeLessThan(1.5)
    // But not through the wall behind it; the south wall ends at y = 0.3.
    const at = world([piece({ ort: [8, 0.6] })]).move({ x: 8, y: 0.6, feet: 100 }, [0, -2])
    expect(at.y).toBeGreaterThan(0.3)
  })
})

// The test house: walls of 0.3 m, door at x = 4.15 to 5.15 in the south wall, 2.1 m high; stair x 2 to 6, y 5.5 to 6.5.
describe('hints', () => {
  const found = (change: object, level = 0, house?: (h: any) => void) => hints(world([piece(change)], level, house)).filter((h) => h.includes('„m“'))
  it('are silent about furniture that stands well, also right at a wall', () => {
    expect(found({})).toEqual([])
    expect(found({ ort: [1.3, 7.4] })).toEqual([])
    // Up to 2 cm are measuring errors.
    expect(found({ ort: [1.3, 7.415] })).toEqual([])
  })
  it('name the wall it overlaps, also below a window', () => {
    expect(found({ ort: [1.3, 7.5] })).toEqual([expect.stringMatching(/„m“.*Wand „eg-n“/)])
    expect(found({ ort: [8, 0.5], hoehe: 0.5 })).toEqual([expect.stringMatching(/Wand „eg-s“/)])
    expect(found({ ort: [1, 4], drehung: 90, breite: 2 })).toEqual([])
    expect(found({ ort: [1, 4], drehung: 0, breite: 2 })).toEqual([expect.stringMatching(/Wand „eg-w“/)])
  })
  it('name the door it blocks', () => {
    // 0.6 m before the inner face at y = 0.3.
    expect(found({ ort: [5, 1.15] })).toEqual([expect.stringMatching(/Tür „tuer“/)])
    expect(found({ ort: [5, 1.25] })).toEqual([])
    expect(found({ ort: [6.3, 0.7] })).toEqual([])
    expect(found({ ort: [5, 1.15], hoehe: 0.03 })).toEqual([])
    expect(found({ ort: [5, 1.15], unterkante: 2.1, hoehe: 0.4 })).toEqual([])
    // Behind another wall right in front of the door it is not in the way; beside that wall it is.
    const screen = (h: any) => h.geschosse[0].waende.push({ id: 'schirm', von: [3, 0.6], bis: [7, 0.6], staerke: 0.1 })
    expect(found({ ort: [5, 1], tiefe: 0.4 }, 0, screen)).toEqual([])
    expect(found({ ort: [5, 0.43], tiefe: 0.2 }, 0, screen)).toEqual([expect.stringMatching(/Tür „tuer“/)])
    // Inside another wall that ends in the doorway: only that wall.
    const across = (h: any) => h.geschosse[0].waende.push({ id: 'steg', von: [4.65, 0.2], bis: [4.65, 4], staerke: 0.4 })
    expect(found({ ort: [4.65, 0.6], breite: 0.2, tiefe: 0.2 }, 0, across)).toEqual([expect.stringMatching(/Wand „steg“/)])
    // In the doorway itself: the door, not the wall. Higher than the door, it is in the wall as well.
    expect(found({ ort: [4.65, 0.15], breite: 0.5, tiefe: 0.2 })).toEqual([expect.stringMatching(/Tür „tuer“/)])
    expect(found({ ort: [4.65, 0.15], breite: 0.5, tiefe: 0.2, hoehe: 2.4 })).toEqual([expect.stringMatching(/Wand „eg-s“/), expect.stringMatching(/Tür „tuer“/)])
    // An open passage counts too, on both sides of its wall.
    const passage = (h: any) => {
      h.geschosse[0].waende.push({ id: 'quer', von: [0.3, 3], bis: [9.7, 3], staerke: 0.1 })
      h.geschosse[0].oeffnungen.push({ id: 'bogen', wand: 'quer', art: 'durchgang', abstand: 7, breite: 1, hoehe: 2 })
    }
    for (const y of [2.4, 3.6]) expect(found({ ort: [7.8, y] }, 0, passage)).toEqual([expect.stringMatching(/„bogen“/)])
  })
  it('name a stairwell, a place outside and a low ceiling', () => {
    expect(found({ ort: [4, 5.7] }, 1)).toEqual([expect.stringMatching(/Treppe „treppe“/)])
    // A lamp above the stair hangs over everyone's head.
    expect(found({ ort: [4, 5.7], unterkante: 1.7, hoehe: 0.2 }, 1)).toEqual([])
    expect(found({ ort: [4, 5.7], unterkante: 1.6, hoehe: 0.2 }, 1)).toHaveLength(1)
    expect(found({ ort: [15, 3] })).toEqual([expect.stringMatching(/nicht ganz im Geschoss/)])
    // 3 m less 0.3 m of slab.
    expect(found({ hoehe: 2.7 })).toEqual([])
    expect(found({ hoehe: 2.75 })).toEqual([expect.stringMatching(/Decke oder in das Dach.*2,70 m/)])
    // Knee wall 1 m, 30°: 1.23 m high at y = 0.4, 1.58 m at y = 1.
    const attic = (hoehe: number) => found({ ort: [8, 0.7], hoehe }, 1)
    expect(attic(1.2)).toEqual([])
    expect(attic(1.3)).toEqual([expect.stringMatching(/1,23 m/)])
    expect(found({ ort: [8, 3], hoehe: 9 }, 1, (h) => (h.dach = null))).toEqual([])
    // Up to 2 cm are measuring errors here too.
    expect([found({ hoehe: 2.715 }), found({ hoehe: 2.725 })].map((l) => l.length)).toEqual([0, 1])
    const outside = (x: number) => found({ ort: [x, 3], breite: 1 }).filter((h) => /nicht ganz im Geschoss/.test(h))
    expect([outside(9.515), outside(9.525)].map((l) => l.length)).toEqual([0, 1])
  })
})
