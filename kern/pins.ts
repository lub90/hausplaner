import { houseToWorld, stairHeight, stairRuns, wallHeight, wallShapes, worldToHouse, type WallShape } from './house.ts'
import { hangs, placeLamp } from './lamps.ts'
import type { Location, Point } from './notes.ts'
import { along, contains, distance, inside, middle, type Vec2, type Vec3 } from './plane.ts'
import { dormers, mainUnderside, ridgeHeight, roofParts } from './roof.ts'
import type { House, Storey } from './schema.ts'
import type { World } from './walk.ts'

// Notes hang at a spot that is measured from an element, so that they move and turn with it (docs/projektformat.md).

export type PartKind =
  | 'wall' | 'window' | 'door' | 'passage' | 'stair' | 'furniture' | 'lamp' | 'room' | 'storey' | 'roof' | 'dormer' | 'rooftop' | 'terrace' | 'outbuilding' | 'post'

interface Part {
  kind: PartKind
  name: string | null
  /** Where its measures start, in house coordinates above the finished ground floor. */
  origin: Vec3
  /** Direction of its first measure in degrees, counterclockwise from the x axis of the house. */
  turn: number
  /** Where a note without an exact spot hangs, in house coordinates. */
  usual(): Vec3
  /** Of a wall. */
  shape?: WallShape
}

/** Height of a note without one, and space it keeps below a ceiling. */
const [HEIGHT, BELOW] = [1.5, 0.2]
/** Distance from an edge that counts as on it. */
const ON_EDGE = 0.002

const direction = (a: Vec2, b: Vec2) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI

function rotate([x, y]: Vec2, degrees: number): Vec2 {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [x * c - y * s, x * s + y * c]
}

function toHouse({ origin, turn }: Part, [x, y, z]: Vec3): Vec3 {
  const [dx, dy] = rotate([x, y], turn)
  return [origin[0] + dx, origin[1] + dy, origin[2] + z]
}
const toPart = ({ origin, turn }: Part, [x, y, z]: Vec3): Vec3 => [...rotate([x - origin[0], y - origin[1]], -turn), z - origin[2]]

/** A place in a storey at the usual height, or lower under the roof. */
const upright = (house: House, storey: Storey, p: Vec2): Vec3 => [...p, storey.hoehe_ok + Math.max(0, Math.min(HEIGHT, wallHeight(house, storey, p) - BELOW))]

function wallPart(shape: WallShape): Part {
  const { wall, length, storey } = shape
  const part: Part = {
    kind: 'wall', name: null, origin: [...wall.von, storey.hoehe_ok], turn: direction(wall.von, wall.bis), shape,
    usual() {
      const height = Math.min(HEIGHT, Math.max(...shape.top.map(([, z]) => z)) * 0.7)
      const face = (side: number) => toHouse(part, [length / 2, side * (wall.staerke / 2), height])
      const [x, y] = toHouse(part, [length / 2, wall.staerke / 2 + 0.1, 0])
      return face(contains(storey.umriss, [x, y]) ? 1 : -1)
    },
  }
  return part
}

function collect(house: House): Map<string, Part> {
  const parts = new Map<string, Part>()
  const { dach, aussen } = house
  for (const shape of wallShapes(house)) {
    const { wall, length, storey, openings } = shape
    if (!shape.dormer) parts.set(wall.id, wallPart(shape))
    for (const o of openings) {
      const [x, y] = along(wall.von, wall.bis, o.abstand / length)
      const bottom = storey.hoehe_ok + o.bruestung
      parts.set(o.id, {
        kind: ({ fenster: 'window', tuer: 'door', durchgang: 'passage' } as const)[o.art], name: null, origin: [x, y, bottom], turn: direction(wall.von, wall.bis),
        usual: () => [...along(wall.von, wall.bis, (o.abstand + o.breite / 2) / length), bottom + o.hoehe / 2],
      })
    }
  }
  const runs = stairRuns(house)
  const onStair = (id: string) => (): Vec3 => {
    const run = runs.find((r) => r.id === id)!
    const p = along(run.von, run.bis, 0.5)
    return [...p, stairHeight(run, p) + 0.3]
  }
  for (const storey of house.geschosse) {
    const area = (kind: 'storey' | 'room', name: string, umriss: Vec2[]): Part => ({
      kind, name, origin: [...umriss[0]!, storey.hoehe_ok], turn: 0, usual: () => upright(house, storey, inside(umriss)),
    })
    parts.set(storey.id, area('storey', storey.name, storey.umriss))
    for (const room of storey.raeume) parts.set(room.id, area('room', room.name, room.umriss))
    for (const { id, von, bis } of storey.treppen) parts.set(id, { kind: 'stair', name: null, origin: [...von, storey.hoehe_ok], turn: direction(von, bis), usual: onStair(id) })
    for (const { id, name, ort, drehung, unterkante, hoehe } of storey.moebel) {
      parts.set(id, { kind: 'furniture', name, origin: [...ort, storey.hoehe_ok], turn: drehung, usual: () => [...ort, storey.hoehe_ok + unterkante + hoehe + 0.1] })
    }
    for (const lamp of storey.lampen) {
      const { at, bottom, top } = placeLamp(house, storey, lamp)
      const height = hangs(lamp) ? Math.max(0, bottom - 0.1) : top + 0.1
      parts.set(lamp.id, { kind: 'lamp', name: lamp.name, origin: [...lamp.ort, storey.hoehe_ok], turn: lamp.drehung, usual: () => [...at, storey.hoehe_ok + height] })
    }
  }
  for (const { id, von, bis, hoehe_von } of aussen.treppen) parts.set(id, { kind: 'stair', name: null, origin: [...von, hoehe_von], turn: direction(von, bis), usual: onStair(id) })
  for (const { id, name, umriss, hoehe_ok } of aussen.terrassen) {
    parts.set(id, { kind: 'terrace', name, origin: [...umriss[0]!, hoehe_ok], turn: 0, usual: () => [...inside(umriss), hoehe_ok + HEIGHT] })
  }
  for (const { id, name, umriss, hoehe_ok, hoehe, stuetzen } of aussen.nebengebaeude) {
    parts.set(id, { kind: 'outbuilding', name, origin: [...umriss[0]!, hoehe_ok], turn: 0, usual: () => [...inside(umriss), hoehe_ok + Math.min(HEIGHT, Math.max(0, hoehe - BELOW))] })
    for (const { id: post, ort, breite } of stuetzen) {
      parts.set(post, { kind: 'post', name: null, origin: [...ort, hoehe_ok], turn: 0, usual: () => [ort[0] + breite / 2, ort[1], hoehe_ok + Math.min(HEIGHT, hoehe / 2)] })
    }
  }
  const top = house.geschosse.find((g) => g.id === dach?.geschoss)
  if (!dach || !top) return parts
  parts.set(dach.id, { kind: 'roof', name: null, origin: [...top.umriss[0]!, top.hoehe_ok], turn: 0, usual: () => [...inside(top.umriss), (ridgeHeight(house) ?? top.hoehe_ok) + 0.3] })
  for (const { id, from, to, front, ceiling, at } of dormers(house)) {
    parts.set(id, { kind: 'dormer', name: null, origin: [...at(from, front), top.hoehe_ok], turn: direction(at(from, front), at(to, front)), usual: () => [...at((from + to) / 2, front), ceiling + dach.dicke + BELOW] })
  }
  const under = mainUnderside(house)
  for (const { id, outline } of under ? roofParts(house) : []) {
    const place = middle(outline)
    parts.set(id, { kind: 'rooftop', name: null, origin: [...outline[0], under!(outline[0])], turn: 0, usual: () => [...place, under!(place) + 2 * dach.dicke + BELOW] })
  }
  return parts
}

/** Houses never change once they are read. */
const known = new WeakMap<House, Map<string, Part>>()
function partsOf(house: House) {
  const parts = known.get(house) ?? collect(house)
  known.set(house, parts)
  return parts
}

/** Keeps a spot on the face of its wall, however thick that is. Inside a wall there are only reveals, ends and edges. */
function onWall({ wall, length, before, after, top, openings }: WallShape, [x, y, z]: Vec3): Vec3 {
  const half = wall.staerke / 2
  const on = (a: number, b: number) => Math.abs(a - b) <= ON_EDGE
  const reveal = openings.some(({ abstand: from, breite, bruestung: low, hoehe }) => {
    const [across, up] = [x >= from - ON_EDGE && x <= from + breite + ON_EDGE, z >= low - ON_EDGE && z <= low + hoehe + ON_EDGE]
    return across && up && (on(x, from) || on(x, from + breite) || on(z, low) || on(z, low + hoehe))
  })
  const edge = x <= ON_EDGE - before || x >= length + after - ON_EDGE || z >= Math.max(...top.map(([, height]) => height)) - ON_EDGE
  return [x, reveal || edge ? Math.max(-half, Math.min(half, y)) : y < 0 ? -half : half, z]
}

/** What an element is, for its description. */
export function partOf(house: House, id: string): { kind: PartKind; name: string | null } | null {
  const part = partsOf(house).get(id)
  return part ? { kind: part.kind, name: part.name } : null
}

/** The element a floor belongs to. */
export const floorPart = (house: House, storey: string, p: Vec2): string =>
  house.geschosse.find((g) => g.id === storey)?.raeume.find((r) => contains(r.umriss, p))?.id ?? storey

// Adding 0 turns a negative zero into a usual one.
const round = (value: number) => Math.round(value * 1000) / 1000 + 0

/** The place of a point that is pinned here, in the world with heights above sea level: to an element, or in the air. */
export function pinTo({ house, terrain }: World, id: string | null, [x, y, z]: Vec3): Location {
  if (house) {
    const [u, v] = worldToHouse(house.lage, [x, y])
    const height = z - house.lage.ok_eg_nn
    const part = id === null ? undefined : partsOf(house).get(id)
    if (part) return { bauteil: id!, stelle: toPart(part, [u, v, height]).map(round) as Vec3 }
    const storey = house.geschosse.findLast((g) => g.hoehe_ok <= height + ON_EDGE && contains(g.umriss, [u, v]))
    if (storey) return { geschoss: storey.id, punkt: [round(u), round(v)], hoehe: round(height - storey.hoehe_ok) }
  }
  return { punkt: [round(x), round(y)], hoehe: round(z - terrain([x, y])) }
}

/** Where a point hangs, in the world with heights above sea level. Null when its element does not exist here. */
export function spotOf({ house, terrain }: World, location: Location): Vec3 | null {
  if (!('bauteil' in location) && !('geschoss' in location)) return [...location.punkt, terrain(location.punkt) + (location.hoehe ?? HEIGHT)]
  if (!house) return null
  const world = ([x, y, z]: Vec3): Vec3 => [...houseToWorld(house.lage, [x, y]), house.lage.ok_eg_nn + z]
  if ('bauteil' in location) {
    const part = partsOf(house).get(location.bauteil)
    if (!part) return null
    if (!location.stelle) return world(part.usual())
    return world(toHouse(part, part.shape ? onWall(part.shape, location.stelle) : location.stelle))
  }
  const storey = house.geschosse.find((g) => g.id === location.geschoss)
  if (!storey) return null
  return world(location.hoehe === undefined ? upright(house, storey, location.punkt) : [...location.punkt, storey.hoehe_ok + location.hoehe])
}

/** The open points that hang in the view of a variant. */
export const pinned = <T extends Point>(points: T[], variant: string | null): T[] =>
  points.filter((p) => p.ort && (p.status === 'offen' || p.status === 'wartet') && (!p.varianten.length || (variant !== null && p.varianten.includes(variant))))

/** Where to look from at the exact spot of a note: `goal` lies just before the wall it hangs on, so that this wall hides it from behind. */
export function goalOf({ house }: World, location: Location, [x, y, z]: Vec3): { goal: Vec3; normal?: number; onRoof: boolean } {
  if (!house) return { goal: [x, y, z], onRoof: false }
  const [u, v] = worldToHouse(house.lage, [x, y])
  const place: Vec3 = [u, v, z - house.lage.ok_eg_nn]
  const part = 'bauteil' in location ? partsOf(house).get(location.bauteil) : undefined
  if (part?.shape) {
    const [along, across, up] = toPart(part, place)
    return { goal: toHouse(part, [along, across + (across < 0 ? -0.05 : 0.05), up]), normal: part.turn + 90, onRoof: false }
  }
  const under = part?.kind === 'roof' ? mainUnderside(house) : null
  const onRoof = part?.kind === 'rooftop' || part?.kind === 'dormer' || Boolean(under && place[2] > under([u, v]) + ON_EDGE)
  return { goal: place, onRoof, ...(part && ['window', 'door', 'passage'].includes(part.kind) && { normal: part.turn + 90 }) }
}
