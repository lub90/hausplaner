import { areaInside, areaOutside, areaWithout, splitBy } from './area.ts'
import { furnitureOutline, passageZone } from './furniture.ts'
import {
  flights, houseToWorld, isPassage, openableWalls, platforms, stairRuns, stairsFromBelow, stairwell, storeyAbove, wallHeight, wallOutlines, wallShapes,
} from './house.ts'
import { hangs, lampSize, placeLamp } from './lamps.ts'
import { along, contains, distance, strip, type Vec2 } from './plane.ts'
import type { House, Storey, Wall } from './schema.ts'
import { texts } from './texts.ts'
import { BODY, type World } from './walk.ts'

// Things that are possible but usually forgotten follow-up changes. They never block a design.

const SAMPLE = 0.05
const TOLERANCE = 0.02
/** Free depth wanted before and behind a stair. */
const LANDING = 0.8
const GROUND_GAP = 0.25
const SOIL = 0.05
const DOOR_STEP = 0.6
/** Free depth wanted before and behind a door. */
const DOOR_DEPTH = 0.6
/** Flatter things, such as carpets, are in nobody's way. */
const FLAT = 0.05
/** Overlaps smaller than this many square metres are rounding. */
const SMALL = 1e-5

const samples = (a: Vec2, b: Vec2): Vec2[] => {
  const parts = Math.max(1, Math.ceil(distance(a, b) / SAMPLE))
  return Array.from({ length: parts }, (_, i) => along(a, b, (i + 0.5) / parts))
}

/** Whether p lies in the solid part of the wall, at least `depth` below its surface. */
function inWall(storey: Storey, wall: Wall, p: Vec2, depth = 0): boolean {
  const length = distance(wall.von, wall.bis)
  const [ux, uy] = [(wall.bis[0] - wall.von[0]) / length, (wall.bis[1] - wall.von[1]) / length]
  const [dx, dy] = [p[0] - wall.von[0], p[1] - wall.von[1]]
  const s = dx * ux + dy * uy
  if (s < 0 || s > length || Math.abs(dy * ux - dx * uy) > wall.staerke / 2 - depth) return false
  return !storey.oeffnungen.some((o) => o.wand === wall.id && isPassage(o) && s > o.abstand && s < o.abstand + o.breite)
}

function outlineHints(house: House): string[] {
  const shapes = wallShapes(house)
  return house.geschosse.flatMap((storey) => {
    if (!storey.waende.length) return []
    const strips = shapes
      .filter((w) => w.storey === storey)
      .map(({ wall, length, before, after }) =>
        strip(
          along(wall.von, wall.bis, -(before + TOLERANCE) / length),
          along(wall.von, wall.bis, 1 + (after + TOLERANCE) / length),
          wall.staerke + 2 * TOLERANCE,
        ),
      )
    return storey.umriss.flatMap((a, i) => {
      const b = storey.umriss[(i + 1) % storey.umriss.length]!
      const bare = samples(a, b).filter((p) => !strips.some((s) => contains(s, p))).length * SAMPLE
      return bare > 0.3 ? [texts.outlineWithoutWall(storey.name, a, b)] : []
    })
  })
}

function stairHints(house: House): string[] {
  return house.geschosse.flatMap((storey) =>
    storey.treppen.flatMap((stair) => {
      const upper = house.geschosse.find((g) => g.id === stair.nach)!
      const parts = flights(stair)
      const areas = [...parts.map((f) => strip(f.von, f.bis, stair.breite - 2 * TOLERANCE)), ...stair.podeste.map((p) => p.umriss)]
      const crossing = [storey, upper].flatMap((level) =>
        level.waende
          .filter((wall) => samples(wall.von, wall.bis).some((p) => areas.some((area) => contains(area, p)) && inWall(level, wall, p, TOLERANCE)))
          .map((wall) => texts.wallInStair(wall.id, stair.id)),
      )
      if (crossing.length) return crossing

      const [first, last] = [parts[0]!, parts.at(-1)!]
      const [a, b] = [first, last].map((f) => Math.atan2(f.bis[1] - f.von[1], f.bis[0] - f.von[0])) as [number, number]
      // Same limit as for the hole in the slab.
      const slanted = Math.max(Math.abs(Math.cos(a - b)), Math.abs(Math.sin(a - b))) < 0.999
      const free = (level: Storey, from: Vec2, to: Vec2) => {
        const length = distance(from, to)
        for (let d = 1e-6; d < LANDING; d += 0.01) {
          const p = along(from, to, 1 + d / length)
          if (level.waende.some((wall) => inWall(level, wall, p))) return d
        }
        return LANDING
      }
      const below = free(storey, first.bis, first.von)
      const above = free(upper, last.von, last.bis)
      return [
        ...(slanted ? [texts.slantedStair(stair.id)] : []),
        ...(below < LANDING - 0.01 ? [texts.tightStair(stair.id, 'unten', below)] : []),
        ...(above < LANDING - 0.01 ? [texts.tightStair(stair.id, 'oben', above)] : []),
      ]
    }),
  )
}

function roomHints(house: House): string[] {
  return house.geschosse.flatMap((storey) =>
    storey.raeume.flatMap((room) => {
      const edge = room.umriss.flatMap((a, i) => samples(a, room.umriss[(i + 1) % room.umriss.length]!))
      return storey.waende
        // A few samples may lie in the end of a joining wall.
        .filter((wall) => edge.filter((p) => inWall(storey, wall, p, TOLERANCE)).length * SAMPLE > wall.staerke + 0.1)
        .map((wall) => texts.roomInWall(room.id, wall.id))
    }),
  )
}

/** Outer doors far above or below the ground, windows in the soil. */
function openingHints(world: World, house: House): string[] {
  return house.geschosse.flatMap((storey) => {
    const walls = openableWalls(house, storey)
    return storey.oeffnungen.flatMap((door) => {
      const { wall, length } = walls.find((w) => w.wall.id === door.wand)!
      const middle = along(wall.von, wall.bis, (door.abstand + door.breite / 2) / length)
      const reach = wall.staerke / 2 + 0.4
      const normal: Vec2 = [((wall.bis[1] - wall.von[1]) / length) * reach, ((wall.von[0] - wall.bis[0]) / length) * reach]
      const outside = ([[middle[0] + normal[0], middle[1] + normal[1]], [middle[0] - normal[0], middle[1] - normal[1]]] as Vec2[]).find(
        (p) => !contains(storey.umriss, p),
      )
      if (!outside) return []
      const floor = house.lage.ok_eg_nn + storey.hoehe_ok
      const [x, y] = houseToWorld(house.lage, outside)
      if (!isPassage(door)) {
        // A terrace replaces the ground, also where it lies deeper.
        const paved = platforms(house).filter((t) => contains(t.umriss, outside)).map((t) => house.lage.ok_eg_nn + t.hoehe_ok)
        const depth = (paved.length ? Math.max(...paved) : world.terrain([x, y])) - floor - door.bruestung
        return depth > SOIL ? [texts.windowInSoil(door.id, depth)] : []
      }
      const difference = world.settle({ x, y, feet: floor }).feet - floor
      return Math.abs(difference) > DOOR_STEP ? [texts.doorStep(door.id, difference)] : []
    })
  })
}

function furnitureHints(house: House): string[] {
  return house.geschosse.flatMap((storey) => {
    if (!storey.moebel.length) return []
    const walls = wallOutlines(house, storey)
    const openable = openableWalls(house, storey).map((w) => w.wall)
    const doors = storey.oeffnungen.filter(isPassage).map((o) => {
      const wall = openable.find((w) => w.id === o.wand)!
      const zone = (depth: number) => passageZone(wall, o.abstand, o.abstand + o.breite, depth)
      // What another wall hides from the door is not in its way.
      const free = splitBy(zone(DOOR_DEPTH), [], walls.filter((w) => w.wall.id !== wall.id).map((w) => w.outline))
        .filter((p) => p.layer === 0 && areaInside([p.outline], zone(0)) > SMALL)
      return { o, wall, free: free.map((p) => p.outline) }
    })
    const roofed = storeyAbove(house, storey) !== undefined || house.dach !== null
    return storey.moebel.flatMap((f) => {
      const [outline, inner] = [furnitureOutline(f), furnitureOutline(f, -TOLERANCE)]
      const top = f.unterkante + f.hoehe
      const under = doors.filter(({ o }) => top <= o.hoehe)
      const free = Math.min(...outline.map((p) => wallHeight(house, storey, p)))
      return [
        ...walls
          .filter(({ wall, outline: solid }) => {
            const gaps = under.filter((d) => d.wall.id === wall.id).map(({ o }) => passageZone(wall, o.abstand, o.abstand + o.breite, TOLERANCE))
            return areaWithout([solid], gaps, [inner]) > SMALL
          })
          .map(({ wall }) => texts.furnitureInWall(f.id, wall.id)),
        ...doors
          .filter(({ o, free }) => top > FLAT && f.unterkante < o.hoehe && areaInside(free, inner) > SMALL)
          .map(({ o }) => texts.furnitureAtDoor(f.id, o.id, DOOR_DEPTH)),
        ...stairsFromBelow(house, storey)
          .filter(({ stair }) => f.unterkante < BODY && areaInside([inner], stairwell(stair)) > SMALL)
          .map(({ stair }) => texts.furnitureOverStair(f.id, stair.id)),
        ...(areaOutside([inner], storey.umriss) > SMALL ? [texts.furnitureOutside(f.id)] : []),
        ...(roofed && top > free + TOLERANCE ? [texts.furnitureTooHigh(f.id, free)] : []),
      ]
    })
  })
}

function lampHints(house: House): string[] {
  return house.geschosse.flatMap((storey) => {
    if (!storey.lampen.length) return []
    const walls = wallOutlines(house, storey)
    const above = storeyAbove(house, storey)
    const openings = above ? stairsFromBelow(house, above).map(({ stair }) => ({ id: stair.id, outline: stairwell(stair) })) : []
    const roofed = above !== undefined || house.dach !== null
    return storey.lampen.map((lamp) => placeLamp(house, storey, lamp)).flatMap(({ lamp, at, outline, top, free }) => {
      const { width, depth } = lampSize(lamp)
      const most = Math.min(width * TOLERANCE, (width * depth) / 2)
      return [
        ...walls.filter((w) => areaInside([outline], w.outline) > most).map(({ wall }) => texts.lampInWall(lamp.id, wall.id)),
        ...(areaOutside([outline], storey.umriss) > most ? [texts.lampOutside(lamp.id)] : []),
        ...(roofed && top > free + TOLERANCE ? [texts.lampTooHigh(lamp.id, free)] : []),
        ...(hangs(lamp) ? openings.filter((o) => contains(o.outline, at)).map((o) => texts.lampWithoutCeiling(lamp.id, o.id)) : []),
      ]
    })
  })
}

/** Outside stairs with their lower end and the ground there, both above the finished ground floor. */
export function stairFeet(world: World): { id: string; bottom: number; ground: number }[] {
  const { house, terrain } = world
  if (!house) return []
  return stairRuns(house)
    .filter((s) => s.outside)
    .map((s) => ({ id: s.id, bottom: s.bottom, ground: terrain(houseToWorld(house.lage, s.von)) - house.lage.ok_eg_nn }))
}

export function hints(world: World): string[] {
  const { house } = world
  if (!house) return []
  // A stair that starts on a terrace has no ground at its foot.
  const onTerrace = (id: string) => {
    const stair = house.aussen.treppen.find((s) => s.id === id)!
    return house.aussen.terrassen.some((t) => contains(t.umriss, stair.von))
  }
  return [
    ...outlineHints(house),
    ...stairHints(house),
    ...roomHints(house),
    ...openingHints(world, house),
    ...furnitureHints(house),
    ...lampHints(house),
    ...stairFeet(world)
      .filter((s) => Math.abs(s.bottom - s.ground) > GROUND_GAP && !onTerrace(s.id))
      .map((s) => texts.stairFoot(s.id, s.bottom - s.ground)),
  ]
}

