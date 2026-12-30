import { describe, expect, it } from 'vitest'
import { splitBy } from './area.ts'
import { wallShapes } from './house.ts'
import { facePieces, lidPieces, type Piece } from './pieces.ts'
import { contains, signedArea, type Vec2 } from './plane.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

const area = ({ outline, holes }: Piece) => Math.abs(signedArea(outline)) - holes.reduce((sum, h) => sum + Math.abs(signedArea(h)), 0)
const total = (pieces: Piece[]) => pieces.reduce((sum, p) => sum + area(p), 0)
const at = (pieces: Piece[], p: Vec2) => pieces.findIndex(({ outline, holes }) => contains(outline, p) && !holes.some((h) => contains(h, p)))
const square = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

/** The test house, 10 × 8 m with walls of 0.3 m, with a thin wall across the ground floor at x = 4.05 and a door in it. */
function shapes(change: object = {}, door = true) {
  const raw: any = testHouse()
  Object.assign(raw.geschosse[0], { treppen: [] })
  raw.geschosse[0].waende.push({ id: 'innen', von: [4.05, 0.15], bis: [4.05, 7.85], staerke: 0.115, ...change })
  if (door) raw.geschosse[0].oeffnungen.push({ id: 'innentuer', wand: 'innen', art: 'tuer', abstand: 3, breite: 0.9, bruestung: 0, hoehe: 2 })
  const house = parseHouse(JSON.stringify(raw))
  if (!house.ok) throw new Error(house.errors.join())
  return wallShapes(house.value).filter((s) => s.storey.id === house.value.geschosse[0]!.id)
}

describe('splitting', () => {
  it('keeps the area and gives rest and covered part their own pieces', () => {
    const pieces = splitBy(square(0, 0, 4, 4), [square(3, 3, 3.5, 3.5)], [square(1, -1, 2, 5)])
    expect(pieces.map(area).sort((a, b) => a - b)).toEqual([4, 4, 7.75].map((v) => expect.closeTo(v, 5)))
    expect(pieces.flatMap((p) => p.holes)).toHaveLength(1)
  })
  it('knows which hole belongs to which piece, also with an island in a hole', () => {
    const pieces = splitBy(square(0, 0, 10, 10), [], [square(2, 2, 8, 8), square(20, 20, 21, 21)])
    expect(pieces.map((p) => [area(p), p.holes.length])).toEqual([[expect.closeTo(64, 5), 1], [expect.closeTo(36, 5), 0]])
    const ring = splitBy(square(0, 0, 10, 10), [square(2, 2, 8, 8)], [square(-1, 4, 11, 6)])
    expect(total(ring)).toBeCloseTo(64, 5)
    expect(ring).toHaveLength(4)
  })
  it('without cuts leaves the outline alone', () => {
    expect(splitBy(square(0, 0, 4, 4), [], [])).toHaveLength(1)
  })
})

describe('floors and ceilings', () => {
  const slab = square(0, 0, 10, 8)
  it('end at the walls: every room has its own piece, and so has every doorway', () => {
    const pieces = lidPieces(slab, [], shapes())
    expect(total(pieces)).toBeCloseTo(80, 4)
    const [west, east, door, wall] = [at(pieces, [2, 4]), at(pieces, [7, 4]), at(pieces, [4.05, 3.6]), at(pieces, [4.05, 1])]
    expect(new Set([west, east, door, wall]).size).toBe(4)
    expect(area(pieces[door]!)).toBeCloseTo(0.9 * 0.115, 4)
    expect(area(pieces[west]!)).toBeCloseTo((4.05 - 0.0575 - 0.3) * 7.4, 4)
  })
  it('stay in one piece without walls', () => {
    expect(lidPieces(slab, [square(1, 1, 2, 2)], [])).toEqual([{ outline: expect.anything(), holes: [expect.anything()], layer: 0 }])
  })
})

describe('wall faces', () => {
  const faces = (list = shapes(), id = 'eg-n') => {
    const shape = list.find((s) => s.wall.id === id)!
    return ([1, -1] as const).map((side) => facePieces(shape, side, list))
  }
  it('end where another wall stands against them, on that side only', () => {
    // The north wall runs from east to west: seen along it, the inside lies on the left.
    const [right, left] = faces()
    const wall = shapes().find((s) => s.wall.id === 'eg-n')!.wall
    const along = Math.abs(wall.von[0] - 4.05)
    expect(at(left!, [along - 1, 1])).not.toBe(at(left!, [along + 1, 1]))
    expect(at(right!, [along - 1, 1])).toBe(at(right!, [along + 1, 1]))
    const hidden = left!.find((p) => contains(p.outline, [along, 1]))!
    expect(area(hidden) / 0.115).toBeCloseTo(2.7, 0)
  })
  it('do not end at a wall that stops before them', () => {
    const [, left] = faces(shapes({ bis: [4.05, 7] }, false))
    const wall = shapes().find((s) => s.wall.id === 'eg-n')!.wall
    const along = Math.abs(wall.von[0] - 4.05)
    expect(at(left!, [along - 1, 1])).toBe(at(left!, [along + 1, 1]))
  })
  it('keep openings open', () => {
    const list = shapes()
    const [side] = faces(list, 'innen')
    expect(at(side!, [3.4, 1])).toBe(-1)
    expect(at(side!, [3.4, 2.3])).toBeGreaterThanOrEqual(0)
  })
})
