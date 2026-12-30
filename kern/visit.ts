import { houseToWorld, worldToHouse } from './house.ts'
import type { Location } from './notes.ts'
import { storeyAt } from './place.ts'
import { along, bounds, contains, distance, middle, type Vec2 } from './plane.ts'
import type { House } from './schema.ts'
import { startPose, type Pose, type Position, type World } from './walk.ts'

/** Distances in metres to try, the best view first. */
const AROUND = [0, 1.5, 2, 1, 2.5, 0.6]
const DIRECTIONS = 16
const FLOOR_GAP = 0.35

interface Target {
  /** In house coordinates. */
  point: Vec2
  /** Above the finished ground floor. */
  floor: number
  /** Where to stand, if that matters. */
  within?: Vec2[]
  /** Too close to see it from its own middle. */
  solid?: boolean
}

/** A point inside the outline, also for angled rooms. */
function inside(outline: Vec2[]): Vec2 {
  const box = bounds(outline)
  const centre: Vec2 = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]
  if (contains(outline, centre)) return centre
  const steps = Array.from({ length: 19 }, (_, i) => (i + 1) / 20)
  const points = steps.flatMap((s) => steps.map((t): Vec2 => [box.minX + (box.maxX - box.minX) * s, box.minY + (box.maxY - box.minY) * t]))
  return points.filter((p) => contains(outline, p)).sort((a, b) => distance(a, centre) - distance(b, centre))[0] ?? middle(outline)
}

/** Where a part is; 'house' for parts that are best seen from outside; null when it does not exist. */
function find(house: House, id: string): Target | 'house' | null {
  if (house.dach?.id === id) return 'house'
  for (const storey of house.geschosse) {
    if (storey.id === id) return 'house'
    const at = { floor: storey.hoehe_ok, within: storey.umriss }
    const wall = storey.waende.find((w) => w.id === id)
    if (wall) return { ...at, point: along(wall.von, wall.bis, 0.5), solid: true }
    const opening = storey.oeffnungen.find((o) => o.id === id)
    if (opening) {
      const { von, bis } = storey.waende.find((w) => w.id === opening.wand)!
      return { ...at, point: along(von, bis, (opening.abstand + opening.breite / 2) / distance(von, bis)), solid: true }
    }
    const room = storey.raeume.find((r) => r.id === id)
    if (room) return { floor: storey.hoehe_ok, within: room.umriss, point: inside(room.umriss) }
    const stair = storey.treppen.find((t) => t.id === id)
    if (stair) return { ...at, point: along(stair.von, stair.bis, 0.5), solid: true }
  }
  const terrace = house.aussen.terrassen.find((t) => t.id === id)
  if (terrace) return { floor: terrace.hoehe_ok, point: inside(terrace.umriss) }
  const stair = house.aussen.treppen.find((t) => t.id === id)
  return stair ? { floor: stair.hoehe_von, point: along(stair.von, stair.bis, 0.5), solid: true } : null
}

/** A free spot near a place, looking at it. Null when the place does not exist here or cannot be reached. */
export function visit(world: World, location: Location): Pose | null {
  const { house, terrain } = world
  let goal: Vec2
  let feet: number
  let target: Target | null = null
  if ('bauteil' in location || 'geschoss' in location) {
    if (!house) return null
    if ('bauteil' in location) {
      const found = find(house, location.bauteil)
      if (found === 'house') return startPose(world)
      target = found
    } else {
      const storey = house.geschosse.find((g) => g.id === location.geschoss)
      target = storey ? { point: location.punkt, floor: storey.hoehe_ok } : null
    }
    if (!target) return null
    goal = houseToWorld(house.lage, target.point)
    feet = house.lage.ok_eg_nn + target.floor
  } else {
    goal = location.punkt
    feet = terrain(goal)
  }

  const free = (strict: boolean): Pose | null => {
    for (const away of AROUND) {
      if (target?.solid && away === 0) continue
      for (let i = 0; i < (away === 0 ? 1 : DIRECTIONS); i++) {
        const angle = (i / DIRECTIONS) * 2 * Math.PI
        const [x, y] = [goal[0] + away * Math.cos(angle), goal[1] + away * Math.sin(angle)]
        if (strict && target?.within && !contains(target.within, worldToHouse(house!.lage, [x, y]))) continue
        const at = world.settle({ x, y, feet })
        if ((target && Math.abs(at.feet - feet) > FLOOR_GAP) || world.blocked(at)) continue
        const heading = away === 0 ? 0 : (Math.atan2(goal[1] - y, goal[0] - x) * 180) / Math.PI
        return { ...at, heading }
      }
    }
    return null
  }
  return free(true) ?? free(false)
}

const round = (value: number) => Math.round(value * 100) / 100

/** The place where someone stands, as it is written into a point. */
export function placeHere(world: World, at: Position): Location {
  const storey = storeyAt(world, at)
  if (!storey) return { punkt: [round(at.x), round(at.y)] }
  const [x, y] = worldToHouse(world.house!.lage, [at.x, at.y])
  return { geschoss: storey.id, punkt: [round(x), round(y)] }
}
