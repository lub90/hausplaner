import { houseToWorld, isPassage, openableWalls, platforms, worldToHouse } from './house.ts'
import { placeLamp } from './lamps.ts'
import type { Location } from './notes.ts'
import { storeyAt } from './place.ts'
import { goalOf, spotOf } from './pins.ts'
import { along, contains, crossing, distance, distanceToSegment, inside, type Vec2 } from './plane.ts'
import type { House, Level, Wall } from './schema.ts'
import { startPose, type Pose, type Position, type World } from './walk.ts'

/** Distances in metres to try, the best view first. */
const AROUND = [1.5, 2, 1, 2.5, 0.6, 0.4]
/** Directions around a place in degrees. */
const ALL_AROUND = Array.from({ length: 16 }, (_, i) => (i * 360) / 16)
/** Turns away from the straight view at a wall. */
const FACING = [0, 20, -20, 40, -40, 60, -60]
const FLOOR_GAP = 0.35
const EYES = 1.5
/** Height of the eyes of a person, for looking up and down (web/view.ts). */
const EYE_LEVEL = 1.58
const STEEPEST = 85

interface Target {
  /** In house coordinates. */
  point: Vec2
  /** Above the finished ground floor. */
  floor: number
  /** Where to stand, if that matters. */
  within?: Vec2[]
  /** Too close to see it from its own middle. */
  solid?: boolean
  /** Direction straight at a wall, in degrees; it is seen from either side. */
  normal?: number
}

const normalOf = (wall: Wall) => (Math.atan2(wall.bis[1] - wall.von[1], wall.bis[0] - wall.von[0]) * 180) / Math.PI + 90

/** A wall or opening of a storey or outbuilding. */
function findInWalls(house: House, level: Level, id: string): Target | null {
  const at = { floor: level.hoehe_ok, within: level.umriss, solid: true }
  const wall = level.waende.find((w) => w.id === id)
  if (wall) return { ...at, point: along(wall.von, wall.bis, 0.5), normal: normalOf(wall) }
  const opening = level.oeffnungen.find((o) => o.id === id)
  if (!opening) return null
  const { wall: of, length } = openableWalls(house, level).find((w) => w.wall.id === opening.wand)!
  return { ...at, point: along(of.von, of.bis, (opening.abstand + opening.breite / 2) / length), normal: normalOf(of) }
}

/** Where a part is; 'house' for parts that are best seen from outside; null when it does not exist. */
function find(house: House, id: string): Target | 'house' | null {
  const { dach } = house
  if (dach && [dach, ...dach.gauben, ...dach.aufbauten].some((part) => part.id === id)) return 'house'
  for (const storey of house.geschosse) {
    if (storey.id === id) return 'house'
    const at = { floor: storey.hoehe_ok, within: storey.umriss }
    const inWalls = findInWalls(house, storey, id)
    if (inWalls) return inWalls
    const room = storey.raeume.find((r) => r.id === id)
    if (room) return { floor: storey.hoehe_ok, within: room.umriss, point: inside(room.umriss) }
    const item = storey.moebel.find((m) => m.id === id)
    // From the front, which is opposite its back.
    if (item) return { ...at, point: item.ort, solid: true, normal: item.drehung - 90 }
    const lamp = storey.lampen.find((l) => l.id === id)
    if (lamp) return { ...at, point: placeLamp(house, storey, lamp).at, solid: true, ...(lamp.art === 'wand' && { normal: lamp.drehung - 90 }) }
    const stair = storey.treppen.find((t) => t.id === id)
    if (stair) return { ...at, point: along(stair.von, stair.bis, 0.5), solid: true }
  }
  for (const building of house.aussen.nebengebaeude) {
    const at = { floor: building.hoehe_ok, within: building.umriss }
    if (building.id === id) return { ...at, point: inside(building.umriss) }
    const post = building.stuetzen.find((p) => p.id === id)
    if (post) return { ...at, point: post.ort, solid: true }
    const inWalls = findInWalls(house, building, id)
    if (inWalls) return inWalls
  }
  const terrace = house.aussen.terrassen.find((t) => t.id === id)
  if (terrace) return { floor: terrace.hoehe_ok, within: terrace.umriss, point: inside(terrace.umriss) }
  const stair = house.aussen.treppen.find((t) => t.id === id)
  return stair ? { floor: stair.hoehe_von, point: along(stair.von, stair.bis, 0.5), solid: true } : null
}

/** Whether a house has the place. Points on the plot do not depend on the house. */
export function hasPlace(house: House, location: Location): boolean {
  if ('bauteil' in location) return find(house, location.bauteil) !== null
  return !('geschoss' in location) || house.geschosse.some((g) => g.id === location.geschoss)
}

/** Whether a wall at eye level stands between two points. Doors and passages are open; the wall of the goal itself does not count. */
function hidden(house: House, floor: number, from: Vec2, goal: Vec2): boolean {
  const storey = house.geschosse.findLast((g) => g.hoehe_ok <= floor + EYES) ?? house.geschosse[0]!
  return storey.waende.some((wall) => {
    if (distanceToSegment(wall.von, wall.bis, goal) <= wall.staerke / 2 + 1e-6) return false
    const s = crossing(wall.von, wall.bis, from, goal)
    if (s === null) return false
    const place = s * distance(wall.von, wall.bis)
    return !storey.oeffnungen.some((o) => o.wand === wall.id && isPassage(o) && place > o.abstand && place < o.abstand + o.breite)
  })
}

/** A free spot near the exact spot of a note, looking at it. */
function visitSpot(world: World, location: Location): Visit | null {
  const { house, terrain } = world
  const spot = spotOf(world, location)
  if (!spot) return null
  const { goal, normal, onRoof } = goalOf(world, location, spot)
  if (onRoof) return startPose(world)
  const point: Vec2 = [goal[0], goal[1]]
  const target = { point, solid: true, ...(normal !== undefined && { normal }) }
  const places: Target[] = []
  if (house) {
    const storey = house.geschosse.findLast((g) => g.hoehe_ok <= goal[2] + 0.01 && contains(g.umriss, point))
    const room = storey?.raeume.find((r) => contains(r.umriss, point))
    if (room) places.push({ ...target, floor: storey!.hoehe_ok, within: room.umriss })
    if (storey) places.push({ ...target, floor: storey.hoehe_ok, within: storey.umriss })
    for (const { umriss, hoehe_ok } of platforms(house)) if (contains(umriss, point)) places.push({ ...target, floor: hoehe_ok })
  }
  places.push({ ...target, floor: terrain([spot[0], spot[1]]) - (house?.lage.ok_eg_nn ?? 0) })
  for (const place of places) {
    const pose = look(world, house, place, true)
    if (!pose) continue
    const up = Math.atan2(spot[2] - pose.feet - EYE_LEVEL, Math.hypot(spot[0] - pose.x, spot[1] - pose.y))
    return { ...pose, pitch: Math.max(-STEEPEST, Math.min(STEEPEST, (up * 180) / Math.PI)) }
  }
  return null
}

/** `pitch`: how far to look up, in degrees; without it straight ahead. */
export type Visit = Pose & { pitch?: number }

/** A free spot near a place, looking at it. Null when the place does not exist here or cannot be reached. */
export function visit(world: World, location: Location): Visit | null {
  const { house, terrain } = world
  if ('bauteil' in location ? location.stelle : location.hoehe !== undefined) return visitSpot(world, location)
  if (!('bauteil' in location) && !('geschoss' in location)) {
    return look(world, null, { point: location.punkt, floor: terrain(location.punkt) }, false)
  }
  if (!house) return null
  if ('bauteil' in location) {
    const target = find(house, location.bauteil)
    if (target === 'house') return startPose(world)
    // Better a view from beside it than none.
    return target && (look(world, house, target, true) ?? look(world, house, target, false))
  }
  const storey = house.geschosse.find((g) => g.id === location.geschoss)
  if (!storey) return null
  const room = storey.raeume.find((r) => contains(r.umriss, location.punkt))
  const target = { point: location.punkt, floor: storey.hoehe_ok }
  return look(world, house, { ...target, within: room?.umriss ?? storey.umriss }, true) ?? look(world, house, { ...target, within: storey.umriss }, true)
}

/** The first good spot around the target. All in house coordinates if there is a house, so its turn makes no difference. */
function look(world: World, house: House | null, target: Target, strict: boolean): Pose | null {
  const { point: goal, normal } = target
  const toWorld = (p: Vec2) => (house ? houseToWorld(house.lage, p) : p)
  const feet = target.floor + (house?.lage.ok_eg_nn ?? 0)
  const spots: [away: number, degrees: number][] =
    normal === undefined
      ? AROUND.flatMap((away) => ALL_AROUND.map((degrees): [number, number] => [away, degrees]))
      : FACING.flatMap((turn) => AROUND.flatMap((away) => [0, 180].map((side): [number, number] => [away, normal + side + turn])))
  if (!target.solid) spots.unshift([0, 0])
  for (const [away, degrees] of spots) {
    const angle = (degrees * Math.PI) / 180
    const spot: Vec2 = [goal[0] + away * Math.cos(angle), goal[1] + away * Math.sin(angle)]
    if (strict && target.within && !contains(target.within, spot)) continue
    const [x, y] = toWorld(spot)
    const at = world.settle({ x, y, feet })
    if ((house && Math.abs(at.feet - feet) > FLOOR_GAP) || world.blocked(at)) continue
    if (house && away > 0 && hidden(house, target.floor, spot, goal)) continue
    return { ...at, heading: away === 0 ? 0 : degrees + 180 + (house?.lage.drehung ?? 0) }
  }
  return null
}

const round = (value: number) => Math.round(value * 100) / 100

/** The place where someone stands, as it is written into a point. */
export function placeHere(world: World, at: Position): Location {
  const storey = storeyAt(world, at)
  if (!storey) return { punkt: [round(at.x), round(at.y)] }
  const [x, y] = worldToHouse(world.house!.lage, [at.x, at.y])
  return { geschoss: storey.id, punkt: [round(x), round(y)] }
}
