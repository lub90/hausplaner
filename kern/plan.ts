import polylabel from 'polylabel'
import { areaInside, difference, intersection } from './area.ts'
import { heightLines } from './heights.ts'
import { carrier, flights, stairOutlines, stairsFromBelow, stairSteps, storeyAbove, wallOutlines, wallShapes } from './house.ts'
import { livingAreas } from './living.ts'
import { along, bounds, contains, corners, distance, edges, isRectangle, middle, signedArea, strip, type Vec2 } from './plane.ts'
import { footprint } from './pieces.ts'
import { ceilingZone, roofZone } from './roof.ts'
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
  /** The same for all flights of a stair. */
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
  /** One for each flight. */
  stairs: PlanStair[]
  /** Landings between the flights. */
  landings: { outline: Vec2[]; covered: boolean }[]
  /** Parts of dormers above the cut. */
  above: Vec2[][]
  rooms: PlanRoom[]
  /** Lines of equal clear height under a sloping roof. */
  heights: { height: number; line: [Vec2, Vec2] }[]
  dimensions: Dimension[]
  /** Direction of north. */
  north: Vec2
}

function openingsOf(house: House, storey: Storey): PlanOpening[] {
  return storey.oeffnungen.map((o) => {
    const wall = carrier(house, storey, o)
    const length = distance(wall.von, wall.bis)
    const at = (s: number) => along(wall.von, wall.bis, s / length)
    return {
      id: o.id, art: o.art, ends: [at(o.abstand), at(o.abstand + o.breite)], thickness: wall.staerke,
      width: o.breite, height: o.hoehe, sill: o.bruestung, cut: o.bruestung < CUT && o.bruestung + o.hoehe > CUT,
    }
  })
}

function stairsOf(house: House, storey: Storey): Pick<FloorPlan, 'stairs' | 'landings'> {
  const own = storey.treppen.map((stair) => ({ stair, from: storey }))
  // The one from the storey right below comes first and hides those from further down.
  const all = [...own, ...stairsFromBelow(house, storey).toReversed()].map((s) => ({ ...s, ...stairOutlines(s.stair) }))
  const hidden = (i: number, outline: Vec2[]) =>
    all[i]!.from !== storey && all.slice(0, i).some((other) => areaInside([...other.flights, ...other.landings], outline) > 0.01)
  const landings = all.flatMap((s, i) => s.landings.map((outline) => ({ outline, covered: hidden(i, outline) })))
  const stairs = all.flatMap(({ stair, from }, i) => flights(stair).map(({ von, bis, steigungen: steps }): PlanStair => {
    const [a, b, c, d] = strip(von, bis, stair.breite) as [Vec2, Vec2, Vec2, Vec2]
    return {
      id: stair.id,
      outline: [a, b, c, d],
      treads: Array.from({ length: steps - 1 }, (_, i) => [along(a, b, (i + 1) / steps), along(d, c, (i + 1) / steps)]),
      walk: [von, bis],
      steps,
      rise: (house.geschosse.find((g) => g.id === stair.nach)!.hoehe_ok - from.hoehe_ok) / stairSteps(stair),
      run: distance(von, bis) / steps,
      covered: hidden(i, [a, b, c, d]),
    }
  }))
  return { stairs, landings }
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

/** The walls without their openings, apart: those the cut meets, lower ones under a roof, and dormers above it. */
function wallsOf(house: House, storey: Storey, outlines: ReturnType<typeof wallOutlines>, openings: PlanOpening[]): Pick<FloorPlan, 'walls' | 'lowWalls' | 'above'> {
  // An opening cuts its own wall only, as in the 3D view.
  const withoutOpenings = ({ wall, outline }: ReturnType<typeof wallOutlines>[number]) => {
    const own = openings.filter((o) => o.cut && storey.oeffnungen.some((p) => p.id === o.id && p.wand === wall.id))
    return difference([outline], own.map((o) => strip(...o.ends, o.thickness + 2 * SAME)))
  }
  const pieces = outlines.flatMap(withoutOpenings)
  // Fronts and cheeks of dormers stand on the roof: the cut meets them where that is still lower.
  const onRoof = wallShapes(house).filter((w) => w.storey === storey && w.bottom).flatMap((w) => withoutOpenings({ wall: w.wall, outline: footprint(w) }))
  const main = onRoof.length ? roofZone(house, storey.hoehe_ok + CUT) : null
  const above = Array.isArray(main) ? intersection(onRoof, [main]) : main === 'all' ? difference(onRoof, []) : []
  const met = Array.isArray(main) ? difference(onRoof, [main]) : main === 'none' ? onRoof : []
  const zone = storeyAbove(house, storey) ? 'all' : (ceilingZone(house, storey.hoehe_ok + CUT, true) ?? 'all')
  if (zone === 'all') return { walls: difference([...pieces, ...met], []), lowWalls: [], above }
  if (zone === 'none') return { walls: [], lowWalls: difference(pieces, []), above }
  return { walls: intersection([...pieces, ...met], [...zone, ...met]), lowWalls: difference(pieces, [...zone, ...met]), above }
}

export function floorPlan(house: House, storey: Storey): FloorPlan {
  const openings = openingsOf(house, storey)
  const outlines = wallOutlines(house, storey)
  const { stairs, landings } = stairsOf(house, storey)
  const box = bounds(storey.umriss)
  const turn = (house.lage.drehung * Math.PI) / 180
  return {
    box,
    outline: storey.umriss,
    ...wallsOf(house, storey, outlines, openings),
    openings,
    stairs,
    landings,
    rooms: roomsOf(house, storey, [...outlines.map((w) => w.outline), ...[...stairs, ...landings].map((s) => s.outline)]),
    heights: storeyAbove(house, storey) ? [] : [1, 2].flatMap((height) => heightLines(house, height, true).map((line) => ({ height, line }))),
    dimensions: dimensionsOf(storey, openings, box),
    north: [Math.sin(turn), Math.cos(turn)],
  }
}
