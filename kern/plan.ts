import polylabel from 'polylabel'
import { areaInside, difference, intersection } from './area.ts'
import { stairsFromBelow, storeyAbove, wallOutlines } from './house.ts'
import { livingAreas } from './living.ts'
import { along, bounds, contains, corners, distance, edges, isRectangle, middle, signedArea, strip, type Vec2 } from './plane.ts'
import { roofZone } from './roof.ts'
import type { House, Opening, Storey } from './schema.ts'

// What a floor plan shows, in metres in house coordinates. Drawing it on paper is up to server/pdf.ts.

/** Floor plans show the walls as if cut at this height above the floor. */
const CUT = 1
/** Corners and openings closer together than this are one place. */
const SAME = 0.001
export const SIDES = ['south', 'north', 'west', 'east'] as const
export type Side = (typeof SIDES)[number]

export interface PlanOpening {
  id: string
  art: Opening['art']
  /** On the axis of the wall. */
  ends: [Vec2, Vec2]
  thickness: number
  width: number
  height: number
  sill: number
  /** Whether it interrupts the wall at the height of the cut. */
  cut: boolean
}

export interface PlanStair {
  id: string
  outline: Vec2[]
  /** Edges between the treads. */
  treads: [Vec2, Vec2][]
  /** From the bottom to the top. */
  walk: [Vec2, Vec2]
  steps: number
  rise: number
  run: number
  /** Lies under a stair that starts on this storey, which hides it. */
  covered: boolean
}

export interface PlanRoom {
  name: string
  floor: number
  /** Null: unclear. */
  living: number | null
  /** Clear size along x and y; only for rectangles along the axes. */
  size: [number, number] | null
  /** Where the text goes, and how much room there is around it. */
  at: Vec2
  radius: number
}

export interface Dimension {
  side: Side
  /** 0 is next to the house. */
  row: number
  /** Along x or y, ascending. */
  points: number[]
}

export interface FloorPlan {
  box: ReturnType<typeof bounds>
  outline: Vec2[]
  /** Outer rings counterclockwise, holes clockwise. */
  walls: Vec2[][]
  /** Walls under a roof that end below the cut. */
  lowWalls: Vec2[][]
  openings: PlanOpening[]
  stairs: PlanStair[]
  rooms: PlanRoom[]
  /** Lines of equal clear height under a sloping roof. */
  heights: { height: number; line: [Vec2, Vec2] }[]
  dimensions: Dimension[]
  /** Direction of north. */
  north: Vec2
}

function openingsOf(storey: Storey): PlanOpening[] {
  return storey.oeffnungen.map((o) => {
    const wall = storey.waende.find((w) => w.id === o.wand)!
    const length = distance(wall.von, wall.bis)
    const at = (s: number) => along(wall.von, wall.bis, s / length)
    return {
      id: o.id, art: o.art, ends: [at(o.abstand), at(o.abstand + o.breite)], thickness: wall.staerke,
      width: o.breite, height: o.hoehe, sill: o.bruestung, cut: o.bruestung < CUT && o.bruestung + o.hoehe > CUT,
    }
  })
}

function stairsOf(house: House, storey: Storey): PlanStair[] {
  const own = storey.treppen.map((stair) => ({ stair, from: storey }))
  // The one from the storey right below comes first and hides those from further down.
  const all = [...own, ...stairsFromBelow(house, storey).toReversed()].map((s) => ({ ...s, outline: strip(s.stair.von, s.stair.bis, s.stair.breite) }))
  return all.map(({ stair, from, outline }, i) => {
    const [a, b, c, d] = outline as [Vec2, Vec2, Vec2, Vec2]
    const { steigungen: steps } = stair
    return {
      id: stair.id,
      outline: [a, b, c, d],
      treads: Array.from({ length: steps - 1 }, (_, i) => [along(a, b, (i + 1) / steps), along(d, c, (i + 1) / steps)]),
      walk: [stair.von, stair.bis],
      steps,
      rise: (house.geschosse.find((g) => g.id === stair.nach)!.hoehe_ok - from.hoehe_ok) / steps,
      run: distance(stair.von, stair.bis) / steps,
      covered: from !== storey && all.slice(0, i).some((other) => areaInside([other.outline], outline) > 0.01),
    }
  })
}

/** The place in the room farthest from walls and stairs. */
function textPlace(room: Vec2[], taken: Vec2[][]): { at: Vec2; radius: number } {
  const free = difference([room], taken)
  const outer = free.filter((ring) => signedArea(ring) > 0).sort((a, b) => signedArea(b) - signedArea(a))[0]
  if (!outer) return { at: middle(room), radius: 0 }
  const holes = free.filter((ring) => signedArea(ring) < 0 && contains(outer, ring[0]!))
  const [x, y, radius] = ((p) => [p[0]!, p[1]!, p.distance])(polylabel([outer, ...holes], 0.01))
  return radius > 0 ? { at: [x, y], radius } : { at: middle(outer), radius: 0 }
}

function roomsOf(house: House, storey: Storey, taken: Vec2[][]): PlanRoom[] {
  // Terraces are not part of a storey, so their share does not matter.
  const areas = livingAreas(house, 0).storeys.find((s) => s.id === storey.id)!.rooms
  return storey.raeume.map(({ name, umriss }, i) => {
    const { minX, maxX, minY, maxY } = bounds(umriss)
    const { floor, living } = areas[i]!
    return { name, floor, living, size: isRectangle(umriss) ? [maxX - minX, maxY - minY] : null, ...textPlace(umriss, taken) }
  })
}

function heightLines(house: House, storey: Storey, box: FloorPlan['box']): FloorPlan['heights'] {
  if (storeyAbove(house, storey)) return []
  return [1, 2].flatMap((height) => {
    const zone = roofZone(house, storey.hoehe_ok + height)
    if (!Array.isArray(zone)) return []
    const inner = bounds(zone)
    const [x0, x1] = [Math.max(inner.minX, box.minX), Math.min(inner.maxX, box.maxX)]
    const [y0, y1] = [Math.max(inner.minY, box.minY), Math.min(inner.maxY, box.maxY)]
    const inside = (v: number, min: number, max: number) => v > min + SAME && v < max - SAME
    const lines: [Vec2, Vec2][] = [
      ...[inner.minY, inner.maxY].filter((y) => inside(y, box.minY, box.maxY)).map((y): [Vec2, Vec2] => [[x0, y], [x1, y]]),
      ...[inner.minX, inner.maxX].filter((x) => inside(x, box.minX, box.maxX)).map((x): [Vec2, Vec2] => [[x, y0], [x, y1]]),
    ]
    return lines.map((line) => ({ height, line }))
  })
}

function dimensionsOf(storey: Storey, openings: PlanOpening[], box: FloorPlan['box']): Dimension[] {
  const outline = corners(signedArea(storey.umriss) < 0 ? storey.umriss.toReversed() : storey.umriss)
  return SIDES.flatMap((side): Dimension[] => {
    const [u, v] = side === 'south' || side === 'north' ? ([0, 1] as const) : ([1, 0] as const)
    // Counterclockwise the south side runs along +x, the east side along +y, the others back.
    const forward = side === 'south' || side === 'east' ? 1 : -1
    const outward = side === 'south' || side === 'west' ? -1 : 1
    const faces = edges(outline)
      .filter(([a, b]) => Math.abs(b[v] - a[v]) < SAME && (b[u] - a[u]) * forward > SAME)
      .map(([a, b]) => ({ from: Math.min(a[u], b[u]), to: Math.max(a[u], b[u]), at: a[v] }))
    const seen = (at: number, place: number) => !faces.some((f) => f.from < place && f.to > place && (f.at - at) * outward > SAME)
    const inFace = (o: PlanOpening, face: (typeof faces)[number]) => {
      const [a, b] = o.ends
      const depth = (face.at - a[v]) * outward
      return Math.abs(a[v] - b[v]) < SAME && depth > -SAME && depth < o.thickness && Math.min(a[u], b[u]) > face.from - SAME && Math.max(a[u], b[u]) < face.to + SAME
    }
    const [min, max] = u === 0 ? [box.minX, box.maxX] : [box.minY, box.maxY]
    const places = faces.flatMap((face) => [
      ...(seen(face.at, (face.from + face.to) / 2) ? [face.from, face.to] : []),
      ...openings.filter((o) => inFace(o, face) && seen(face.at, (o.ends[0][u] + o.ends[1][u]) / 2)).flatMap((o) => [o.ends[0][u], o.ends[1][u]]),
    ])
    const points = [min, max, ...places].sort((a, b) => a - b).filter((p, i, all) => i === 0 || p - all[i - 1]! > SAME)
    const whole = [min, max]
    return points.length > 2 ? [{ side, row: 0, points }, { side, row: 1, points: whole }] : [{ side, row: 0, points: whole }]
  })
}

/** The walls without their openings, apart: those the cut meets, and lower ones under a roof. */
function wallsOf(house: House, storey: Storey, outlines: ReturnType<typeof wallOutlines>, openings: PlanOpening[]): Pick<FloorPlan, 'walls' | 'lowWalls'> {
  // An opening cuts its own wall only, as in the 3D view.
  const pieces = outlines.flatMap(({ wall, outline }) => {
    const own = openings.filter((o) => o.cut && storey.oeffnungen.some((p) => p.id === o.id && p.wand === wall.id))
    return difference([outline], own.map((o) => strip(...o.ends, o.thickness + 2 * SAME)))
  })
  const zone = storeyAbove(house, storey) ? 'all' : (roofZone(house, storey.hoehe_ok + CUT) ?? 'all')
  if (zone === 'all') return { walls: difference(pieces, []), lowWalls: [] }
  if (zone === 'none') return { walls: [], lowWalls: difference(pieces, []) }
  return { walls: intersection(pieces, zone), lowWalls: difference(pieces, [zone]) }
}

export function floorPlan(house: House, storey: Storey): FloorPlan {
  const openings = openingsOf(storey)
  const outlines = wallOutlines(house, storey)
  const stairs = stairsOf(house, storey)
  const box = bounds(storey.umriss)
  const turn = (house.lage.drehung * Math.PI) / 180
  return {
    box,
    outline: storey.umriss,
    ...wallsOf(house, storey, outlines, openings),
    openings,
    stairs,
    rooms: roomsOf(house, storey, [...outlines.map((w) => w.outline), ...stairs.map((s) => s.outline)]),
    heights: heightLines(house, storey, box),
    dimensions: dimensionsOf(storey, openings, box),
    north: [Math.sin(turn), Math.cos(turn)],
  }
}
