import { along, bounds, closestParameter, contains, distance, distanceToSegment, strip, type Vec2 } from './plane.ts'
import { dormers, mainUnderside, roofProfile, roofUnderside } from './roof.ts'
import type { House, Level, Opening, Outbuilding, Stair, Storey, Wall } from './schema.ts'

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

const isOutbuilding = (level: Level): level is Outbuilding => 'hoehe' in level

/** All floors with walls: storeys, then outbuildings. */
export const levels = (house: House): Level[] => [...house.geschosse, ...house.aussen.nebengebaeude]

/** Clear height above the floor where nothing slopes, or null under a roof. */
function levelHeight(house: House, level: Level): number | null {
  if (isOutbuilding(level)) return level.hoehe
  const above = storeyAbove(house, level)
  if (above) return above.hoehe_ok - above.deckenstaerke - level.hoehe_ok
  return house.dach ? null : OPEN_WALL_HEIGHT
}

/** Wall top at a point, above the finished floor of its storey. */
export function wallHeight(house: House, level: Level, p: Vec2): number {
  return levelHeight(house, level) ?? roofUnderside(house)!(p) - level.hoehe_ok
}

/** Wall top along a line, as [place from 0 to 1, height above the floor]. */
export function wallProfile(house: House, level: Level, a: Vec2, b: Vec2): Vec2[] {
  const height = levelHeight(house, level)
  if (height !== null) return [[0, height], [1, height]]
  return roofProfile(house, a, b).map(([t, z]) => [t, z - level.hoehe_ok])
}

export interface WallShape {
  storey: Level
  wall: Wall
  length: number
  /** Extra length at both ends, so that corners are filled. */
  before: number
  after: number
  /** Upper edge as [distance along the axis, height above the storey floor]. */
  top: Vec2[]
  /** Lower edge of parts that stand on the roof instead of the floor. */
  bottom?: Vec2[]
  openings: Opening[]
}

const samePoint = (a: Vec2, b: Vec2) => distance(a, b) < 0.001

function cornerExtension(storey: Level, wall: Wall, end: Vec2): number {
  const direction = (w: Wall) => Math.atan2(w.bis[1] - w.von[1], w.bis[0] - w.von[0])
  const meeting = storey.waende.filter(
    (w) =>
      w !== wall &&
      (samePoint(w.von, end) || samePoint(w.bis, end)) &&
      Math.abs(Math.sin(direction(w) - direction(wall))) > 0.1,
  )
  return Math.max(0, ...meeting.map((w) => w.staerke / 2))
}

const openingsIn = (level: Level, wall: string) => level.oeffnungen.filter((o) => o.wand === wall)

/** Where the cheeks of a dormer without a front of its own begin: inside the outer wall. */
const IN_WALL = 0.02

/** Fronts and cheeks of the dormers. The front has the id of its dormer and can carry openings. */
function dormerWalls(house: House): WallShape[] {
  const storey = house.geschosse.find((g) => g.id === house.dach?.geschoss)
  const roof = mainUnderside(house)
  if (!storey || !roof) return []
  return dormers(house).flatMap((d) => {
    // Without distance the outer wall itself rises and is the front.
    const inner = d.front > 0 ? d.front + d.wall : IN_WALL
    const height = d.ceiling - storey.hoehe_ok
    const part = (id: string, von: Vec2, bis: Vec2): WallShape => {
      const length = distance(von, bis)
      const wall: Wall = { id, von, bis, staerke: d.wall, tragend: 'unbekannt' }
      return { storey, wall, length, before: 0, after: 0, top: [[0, height], [length, height]], openings: openingsIn(storey, id) }
    }
    const under = (p: Vec2) => roof(p) - storey.hoehe_ok
    const front = part(d.id, d.at(d.from, d.front + d.wall / 2), d.at(d.to, d.front + d.wall / 2))
    // Up to its outer face the front stands on the roof.
    const foot = under(d.at(d.from, d.front))
    if (!d.toFloor) front.bottom = [[0, foot], [front.length, foot]]
    const cheeks = ([['a', d.from + d.wall / 2], ['b', d.to - d.wall / 2]] as const).map(([end, u]) => {
      const cheek = part(`${d.id}-${end}`, d.at(u, inner), d.at(u, d.back))
      // It ends in a point where the main roof is as high as the dormer.
      return { ...cheek, top: [[0, height]] as Vec2[], bottom: [[0, under(cheek.wall.von)], [cheek.length, height]] as Vec2[] }
    })
    return d.front > 0 ? [front, ...cheeks] : cheeks
  })
}

/** Walls that can carry openings: those of the level and the fronts of its dormers. */
export function openableWalls(house: House, level: Level): WallShape[] {
  const fronts = house.dach?.gauben.map((g) => g.id) ?? []
  return wallShapes(house).filter((w) => w.storey === level && (level.waende.includes(w.wall) || fronts.includes(w.wall.id)))
}

/** The wall that carries an opening; it may be the front of a dormer. */
export const carrier = (house: House, level: Level, opening: Opening): Wall =>
  level.waende.find((w) => w.id === opening.wand) ?? dormerWalls(house).find((w) => w.wall.id === opening.wand)!.wall

export function wallShapes(house: House): WallShape[] {
  const own = levels(house).flatMap((storey) =>
    storey.waende.map((wall) => {
      const length = distance(wall.von, wall.bis)
      const before = cornerExtension(storey, wall, wall.von)
      const after = cornerExtension(storey, wall, wall.bis)
      const start = along(wall.von, wall.bis, -before / length)
      const end = along(wall.von, wall.bis, 1 + after / length)
      const full = length + before + after
      const top = wallProfile(house, storey, start, end).map(([t, height]): Vec2 => [t * full - before, height])
      return { storey, wall, length, before, after, top, openings: openingsIn(storey, wall.id) }
    }),
  )
  return [...own, ...dormerWalls(house)]
}

/** Wall face as [along, up]: openings that reach the floor notch the outline, the others are holes. */
export function wallFace({ length, before, after, top, bottom, openings }: WallShape): { outline: Vec2[]; holes: Vec2[][] } {
  // Holes must not touch each other or the outline, or they cannot be triangulated.
  const GAP = 0.001
  const reachFloor = openings.filter((o) => o.bruestung === 0).sort((a, b) => a.abstand - b.abstand)
  const outline: Vec2[] = bottom ? [...bottom] : [[-before, 0]]
  for (const o of reachFloor) {
    const [left, right] = [Math.max(o.abstand + GAP, -before + GAP), Math.min(o.abstand + o.breite - GAP, length + after - GAP)]
    outline.push([left, 0], [left, o.hoehe - GAP], [right, o.hoehe - GAP], [right, 0])
  }
  outline.push(...(bottom ? [] : [[length + after, 0] as Vec2]), ...top.toReversed())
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

/** One end of a wall seen from above, or null if it is a plain straight end. */
function mitre(storey: Storey, wall: Wall, end: Vec2, other: Vec2): { left: Vec2; right: Vec2 } | null {
  const length = distance(end, other)
  const d: Vec2 = [(other[0] - end[0]) / length, (other[1] - end[1]) / length]
  const meeting = storey.waende.flatMap((w) => {
    if (w === wall) return []
    const far = samePoint(w.von, end) ? w.bis : samePoint(w.bis, end) ? w.von : null
    if (!far) return []
    // Counterclockwise from this wall to the other one, 0 to 360°.
    const turn = Math.atan2(d[0] * (far[1] - end[1]) - d[1] * (far[0] - end[0]), d[0] * (far[0] - end[0]) + d[1] * (far[1] - end[1]))
    return [{ turn: turn < 0 ? turn + 2 * Math.PI : turn, half: w.staerke / 2 }]
  })
  const [sin, cos] = [(m: { turn: number }) => Math.sin(m.turn), (m: { turn: number }) => Math.cos(m.turn)]
  if (!meeting.some((m) => Math.abs(sin(m)) > 0.1 && Math.abs(cos(m)) > 0.001)) return null
  meeting.sort((a, b) => a.turn - b.turn)
  const own = wall.staerke / 2
  /** Where the face of this wall meets the face of its neighbour on the same side. */
  const corner = (m: (typeof meeting)[number], side: 1 | -1): Vec2 => {
    const reach = Math.abs(sin(m)) > 0.1 ? (side * (m.half + own * cos(m))) / sin(m) : 0
    const t = Math.min(length, Math.max(-6 * Math.max(own, m.half), reach))
    return [end[0] + d[0] * t - side * own * d[1], end[1] + d[1] * t + side * own * d[0]]
  }
  return { left: corner(meeting[0]!, 1), right: corner(meeting.at(-1)!, -1) }
}

/** The walls that stand on the floor of a storey, seen from above, corners filled. */
export const wallOutlines = (house: House, storey: Storey): { wall: Wall; outline: Vec2[] }[] =>
  wallShapes(house)
    .filter((w) => w.storey === storey && !w.bottom)
    .map(({ wall, length, before, after }) => {
      const [a, b, c, d] = strip(along(wall.von, wall.bis, -before / length), along(wall.von, wall.bis, 1 + after / length), wall.staerke) as [Vec2, Vec2, Vec2, Vec2]
      const [start, end] = [mitre(storey, wall, wall.von, wall.bis), mitre(storey, wall, wall.bis, wall.von)]
      return {
        wall,
        outline: [...(start ? [start.right] : [a]), ...(end ? [end.left, wall.bis, end.right] : [b, c]), ...(start ? [start.left, wall.von] : [d])],
      }
    })

export const wallStrips = (house: House, storey: Storey): Vec2[][] => wallOutlines(house, storey).map((w) => w.outline)

/** Stairs that end on this storey or pass it. */
export function stairsFromBelow(house: House, storey: Storey): { stair: Stair; from: Storey }[] {
  const level = house.geschosse.indexOf(storey)
  return house.geschosse
    .slice(0, level)
    .flatMap((from) => from.treppen.filter((t) => house.geschosse.findIndex((g) => g.id === t.nach) >= level).map((stair) => ({ stair, from })))
}

/** Openings above those stairs. */
export const stairwells = (house: House, storey: Storey): Vec2[][] =>
  stairsFromBelow(house, storey).map(({ stair }) => stairwell(stair))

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

/** All flights of a stair between two storeys, from the bottom up. */
export const flights = (stair: Stair) => [stair, ...stair.podeste].map(({ von, bis, steigungen }) => ({ von, bis, steigungen }))

/**
 * Hole in the slab above a stair, counterclockwise. With landings it is the rectangle around everything, along the first
 * flight; the floor reaches in as far as the end of the last flight.
 */
export function stairwell(stair: Stair): Vec2[] {
  if (!stair.podeste.length) return strip(stair.von, stair.bis, stair.breite)
  const length = distance(stair.von, stair.bis)
  const [ux, uy] = [(stair.bis[0] - stair.von[0]) / length, (stair.bis[1] - stair.von[1]) / length]
  const points = [...flights(stair).flatMap((f) => strip(f.von, f.bis, stair.breite)), ...stair.podeste.flatMap((p) => p.umriss)]
  const box = bounds(points.map(([x, y]) => [x * ux + y * uy, y * ux - x * uy]))
  const corners: Vec2[] = [[box.minX, box.minY], [box.maxX, box.minY], [box.maxX, box.maxY], [box.minX, box.maxY]]
  const last = flights(stair).at(-1)!
  const local = ([x, y]: Vec2): Vec2 => [x * ux + y * uy, y * ux - x * uy]
  const [start, end] = [local(last.von), local(last.bis)]
  const run = distance(start, end)
  const ahead: Vec2 = [(end[0] - start[0]) / run, (end[1] - start[1]) / run]
  const outline = corners.flatMap((a, i): Vec2[] => {
    const b = corners[(i + 1) % 4]!
    const size = distance(a, b)
    const edge: Vec2 = [(b[0] - a[0]) / size, (b[1] - a[1]) / size]
    // Outside is on the right of each edge.
    if (ahead[0] * edge[1] - ahead[1] * edge[0] < 0.999) return [a]
    const depth = (a[0] - end[0]) * ahead[0] + (a[1] - end[1]) * ahead[1]
    if (depth < 0.001) return [a]
    const middle = (end[0] - a[0]) * edge[0] + (end[1] - a[1]) * edge[1]
    const at = (s: number, inward: number): Vec2 => [a[0] + edge[0] * s - ahead[0] * inward, a[1] + edge[1] * s - ahead[1] * inward]
    const [from, to] = [Math.max(0, middle - stair.breite / 2), Math.min(size, middle + stair.breite / 2)]
    return [a, at(from, 0), at(from, depth), at(to, depth), at(to, 0)]
  })
  // At a corner of the rectangle the edge folds back on itself: drop the tip.
  const same = (p: Vec2, q: Vec2) => distance(p, q) < 0.001
  const distinct = outline.filter((p, i) => !same(p, outline.at(i - 1)!))
  const isTip = (p: Vec2, i: number) => {
    const [before, after] = [distinct.at(i - 1)!, distinct[(i + 1) % distinct.length]!]
    const [v, w] = [[before[0] - p[0], before[1] - p[1]], [after[0] - p[0], after[1] - p[1]]] as [Vec2, Vec2]
    return Math.abs(v[0] * w[1] - v[1] * w[0]) < 1e-6 && v[0] * w[0] + v[1] * w[1] > 0
  }
  return distinct.filter((p, i) => !isTip(p, i)).map(([s, t]) => [s * ux - t * uy, s * uy + t * ux])
}

/** Seen from above: every flight, and every landing. */
export const stairOutlines = (stair: Stair) => ({
  flights: flights(stair).map((f) => strip(f.von, f.bis, stair.breite)),
  landings: stair.podeste.map((p) => p.umriss),
})

export const stairSteps = (stair: Stair) => flights(stair).reduce((sum, f) => sum + f.steigungen, 0)

/** Height after the given number of steps. */
function stairLevel(house: House, storey: Storey, stair: Stair, steps: number): number {
  const top = house.geschosse.find((g) => g.id === stair.nach)!.hoehe_ok
  return storey.hoehe_ok + ((top - storey.hoehe_ok) * steps) / stairSteps(stair)
}

/** One entry for each flight. */
export function stairRuns(house: House): StairRun[] {
  const inside = house.geschosse.flatMap((storey) =>
    storey.treppen.flatMap((t) => {
      let climbed = 0
      return flights(t).map(({ von, bis, steigungen }): StairRun => {
        const bottom = stairLevel(house, storey, t, climbed)
        climbed += steigungen
        return { id: t.id, von, bis, width: t.breite, steps: steigungen, bottom, top: stairLevel(house, storey, t, climbed), outside: false }
      })
    }),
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

export function landings(house: House): { outline: Vec2[]; height: number }[] {
  return house.geschosse.flatMap((storey) =>
    storey.treppen.flatMap((t) => {
      let climbed = t.steigungen
      return t.podeste.map((p) => {
        const height = stairLevel(house, storey, t, climbed)
        climbed += p.steigungen
        return { outline: p.umriss, height }
      })
    }),
  )
}

/** Height of a flight at a point, as a slope through the middle of its steps. */
export function stairHeight(stair: StairRun, p: Vec2): number {
  const t = closestParameter(stair.von, stair.bis, p) + 0.5 / stair.steps
  return stair.bottom + (stair.top - stair.bottom) * Math.min(1, t)
}

export interface Railing {
  from: Vec2
  to: Vec2
  /** Floor it stands on. */
  height: number
}

/** Edges of stairwells where neither a wall stands nor the stair is close below. */
export function railings(house: House): Railing[] {
  const [PART, CLOSE] = [0.05, 0.6]
  const runs = stairRuns(house).filter((run) => !run.outside).map((run) => ({ run, outline: strip(run.von, run.bis, run.width) }))
  return slabs(house).flatMap(({ storey, holes, top }) =>
    holes.flatMap((hole) => {
      const needed = (p: Vec2, a: Vec2, b: Vec2) => {
        if (storey.waende.some((w) => distanceToSegment(w.von, w.bis, p) < w.staerke / 2 + 0.1)) return false
        // The hole runs counterclockwise: inside is on the left.
        const length = distance(a, b)
        const inside: Vec2 = [p[0] - ((b[1] - a[1]) / length) * 0.03, p[1] + ((b[0] - a[0]) / length) * 0.03]
        return !runs.some(({ run, outline }) => contains(outline, inside) && Math.abs(stairHeight(run, inside) - top) < CLOSE)
      }
      return hole.flatMap((a, i) => {
        const b = hole[(i + 1) % hole.length]!
        const parts = Math.min(400, Math.max(1, Math.round(distance(a, b) / PART)))
        const found: Railing[] = []
        let start: number | null = null
        for (let k = 0; k <= parts; k++) {
          const guarded = k < parts && needed(along(a, b, (k + 0.5) / parts), a, b)
          if (guarded) start ??= k
          else if (start !== null) {
            // Too short ones are only gaps beside a wall.
            if (((k - start) / parts) * distance(a, b) > 3 * PART) found.push({ from: along(a, b, start / parts), to: along(a, b, k / parts), height: top })
            start = null
          }
        }
        return found
      })
    }),
  )
}

/** Paved places outside with solid ground below: terraces, then the floors of outbuildings. */
export const platforms = (house: House) => [...house.aussen.terrassen, ...house.aussen.nebengebaeude]
