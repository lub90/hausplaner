import { along, distance, strip, type Vec2 } from './plane.ts'
import { roofBreaks, roofUnderside } from './roof.ts'
import type { House, Opening, Stair, Storey, Wall } from './schema.ts'

const radians = (degrees: number) => (degrees * Math.PI) / 180

export function houseToWorld(lage: House['lage'], [x, y]: Vec2): Vec2 {
  const c = Math.cos(radians(lage.drehung))
  const s = Math.sin(radians(lage.drehung))
  return [lage.bezugspunkt[0] + x * c - y * s, lage.bezugspunkt[1] + x * s + y * c]
}

export function worldToHouse(lage: House['lage'], [x, y]: Vec2): Vec2 {
  const c = Math.cos(radians(lage.drehung))
  const s = Math.sin(radians(lage.drehung))
  const dx = x - lage.bezugspunkt[0]
  const dy = y - lage.bezugspunkt[1]
  return [dx * c + dy * s, -dx * s + dy * c]
}

/** Whether one can walk through. */
export const isPassage = (o: Opening) => o.art !== 'fenster' && o.bruestung === 0

export const storeyAbove = (house: House, storey: Storey): Storey | undefined =>
  house.geschosse[house.geschosse.indexOf(storey) + 1]

/** Used only where nothing above limits a wall: top storey without a roof. */
export const OPEN_WALL_HEIGHT = 2.5

/** Wall top at a point, above the finished floor of its storey. */
export function wallHeight(house: House, storey: Storey, p: Vec2): number {
  const above = storeyAbove(house, storey)
  if (above) return above.hoehe_ok - above.deckenstaerke - storey.hoehe_ok
  const roof = roofUnderside(house)
  return roof ? roof(p) - storey.hoehe_ok : OPEN_WALL_HEIGHT
}

export interface WallShape {
  storey: Storey
  wall: Wall
  length: number
  /** Extra length at both ends, so that corners are filled. */
  before: number
  after: number
  /** Upper edge as [distance along the axis, height above the storey floor]. */
  top: Vec2[]
  openings: Opening[]
}

const samePoint = (a: Vec2, b: Vec2) => distance(a, b) < 0.001

function cornerExtension(storey: Storey, wall: Wall, end: Vec2): number {
  const direction = (w: Wall) => Math.atan2(w.bis[1] - w.von[1], w.bis[0] - w.von[0])
  const meeting = storey.waende.filter(
    (w) =>
      w !== wall &&
      (samePoint(w.von, end) || samePoint(w.bis, end)) &&
      Math.abs(Math.sin(direction(w) - direction(wall))) > 0.1,
  )
  return Math.max(0, ...meeting.map((w) => w.staerke / 2))
}

export function wallShapes(house: House): WallShape[] {
  return house.geschosse.flatMap((storey) =>
    storey.waende.map((wall) => {
      const length = distance(wall.von, wall.bis)
      const before = cornerExtension(storey, wall, wall.von)
      const after = cornerExtension(storey, wall, wall.bis)
      const start = along(wall.von, wall.bis, -before / length)
      const end = along(wall.von, wall.bis, 1 + after / length)
      const full = length + before + after
      const breaks = storeyAbove(house, storey) ? [] : roofBreaks(house, start, end)
      const top = [0, ...breaks, 1].map(
        (t): Vec2 => [t * full - before, wallHeight(house, storey, along(start, end, t))],
      )
      return { storey, wall, length, before, after, top, openings: storey.oeffnungen.filter((o) => o.wand === wall.id) }
    }),
  )
}

/** Wall face as [along, up]: openings that reach the floor notch the outline, the others are holes. */
export function wallFace({ length, before, after, top, openings }: WallShape): { outline: Vec2[]; holes: Vec2[][] } {
  // Holes must not touch each other or the outline, or they cannot be triangulated.
  const GAP = 0.001
  const reachFloor = openings.filter((o) => o.bruestung === 0).sort((a, b) => a.abstand - b.abstand)
  const outline: Vec2[] = [[-before, 0]]
  for (const o of reachFloor) {
    const [left, right] = [Math.max(o.abstand + GAP, -before + GAP), Math.min(o.abstand + o.breite - GAP, length + after - GAP)]
    outline.push([left, 0], [left, o.hoehe - GAP], [right, o.hoehe - GAP], [right, 0])
  }
  outline.push([length + after, 0], ...top.toReversed())
  const holes = openings
    .filter((o) => o.bruestung > 0)
    .map((o): Vec2[] => {
      const [l, r, b, t] = [o.abstand + GAP, o.abstand + o.breite - GAP, o.bruestung + GAP, o.bruestung + o.hoehe - GAP]
      return [[l, b], [l, t], [r, t], [r, b]]
    })
  return { outline, holes }
}

export interface Slab {
  storey: Storey
  outline: Vec2[]
  /** Stairwells coming up from below. */
  holes: Vec2[][]
  top: number
  bottom: number
}

/** The walls of a storey seen from above, corners filled. */
export const wallStrips = (house: House, storey: Storey): Vec2[][] =>
  wallShapes(house)
    .filter((w) => w.storey === storey)
    .map(({ wall, length, before, after }) => strip(along(wall.von, wall.bis, -before / length), along(wall.von, wall.bis, 1 + after / length), wall.staerke))

/** Stairs that end on this storey or pass it. */
export function stairsFromBelow(house: House, storey: Storey): { stair: Stair; from: Storey }[] {
  const level = house.geschosse.indexOf(storey)
  return house.geschosse
    .slice(0, level)
    .flatMap((from) => from.treppen.filter((t) => house.geschosse.findIndex((g) => g.id === t.nach) >= level).map((stair) => ({ stair, from })))
}

/** Openings above those stairs. */
export const stairwells = (house: House, storey: Storey): Vec2[][] =>
  stairsFromBelow(house, storey).map(({ stair }) => strip(stair.von, stair.bis, stair.breite))

export function slabs(house: House): Slab[] {
  return house.geschosse.map((storey) => ({
    storey,
    outline: storey.umriss,
    holes: stairwells(house, storey),
    top: storey.hoehe_ok,
    bottom: storey.hoehe_ok - storey.deckenstaerke,
  }))
}

export interface StairRun {
  id: string
  von: Vec2
  bis: Vec2
  width: number
  steps: number
  bottom: number
  top: number
  outside: boolean
}

export function stairRuns(house: House): StairRun[] {
  const inside = house.geschosse.flatMap((storey) =>
    storey.treppen.map((t) => ({
      id: t.id,
      von: t.von,
      bis: t.bis,
      width: t.breite,
      steps: t.steigungen,
      bottom: storey.hoehe_ok,
      top: house.geschosse.find((g) => g.id === t.nach)!.hoehe_ok,
      outside: false,
    })),
  )
  const outside = house.aussen.treppen.map((t) => ({
    id: t.id,
    von: t.von,
    bis: t.bis,
    width: t.breite,
    steps: t.steigungen,
    bottom: t.hoehe_von,
    top: t.hoehe_bis,
    outside: true,
  }))
  return [...inside, ...outside]
}
