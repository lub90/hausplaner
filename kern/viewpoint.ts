import { houseToWorld, OPEN_WALL_HEIGHT, wallHeight, worldToHouse } from './house.ts'
import type { Location } from './notes.ts'
import { storeyAt } from './place.ts'
import { inside, bounds, contains, crossing, distance, edges, type Vec2 } from './plane.ts'
import { roofSkin } from './roof.ts'
import { texts } from './texts.ts'
import type { Result } from './validate.ts'
import { visit } from './visit.ts'
import type { Pose, World } from './walk.ts'

// A place to look from, written as text: the part of the page's address after „#“ (docs/architekt-mit-claude.md).

/** Compass directions in degrees. */
const SIDES = { nord: 0, nordost: 45, ost: 90, suedost: 135, sued: 180, suedwest: 225, west: 270, nordwest: 315 } as const
type SideName = keyof typeof SIDES
const KNOWN = ['variante', 'aussen', 'bauteil', 'geschoss', 'punkt', 'blick', 'neigung']
const LONGEST = 500
const FARTHEST = 1000
const STEEPEST = 85
/** Free ground in front of the house, the best distance first. */
const BEFORE = [11, 13, 9, 7, 5, 3.5]
/** From a corner of a room towards its middle. */
const FROM_CORNER = [0.6, 0.9, 1.3, 1.8, 2.4]
/** As on the page (web/view.ts). */
const EYES = 1.58
/** Clear height needed to stand; walking also leads under lower slopes, where the eyes would be above the roof. */
const HEADROOM = 1.8
const FLOOR_GAP = 0.35

export interface Viewpoint {
  variant: string | null
  place: Location | { aussen: SideName }
  /** 0 north, 90 east; null: towards the place. */
  compass: number | null
  /** Degrees, up is positive; null: whatever suits the place. */
  pitch: number | null
}

export interface View extends Pose {
  pitch: number
}

const number = (text: string) => (/^-?\d{1,6}(\.\d{1,6})?$/.test(text) ? Number(text) : NaN)

export function parseViewpoint(text: string): Result<Viewpoint> {
  const labels = texts.viewpoint
  const refuse = (message: string): Result<Viewpoint> => ({ ok: false, errors: [message] })
  const entries = [...new URLSearchParams(text)]
  const values = new Map(entries)
  const unknown = entries.find(([key]) => !KNOWN.includes(key))
  if (unknown) return refuse(labels.unknown(unknown[0].slice(0, 50), KNOWN))
  const twice = entries.find(([key], i) => entries.findIndex(([other]) => other === key) !== i)
  if (twice) return refuse(labels.twice(twice[0]))
  const long = entries.find(([, value]) => value.length > LONGEST)
  if (long) return refuse(labels.tooLong(long[0]))

  const angle = (key: string, from: number, to: number) => {
    const value = values.get(key)
    if (value === undefined) return null
    const degrees = number(value)
    return degrees >= from && degrees <= to ? degrees : NaN
  }
  const [compass, pitch] = [angle('blick', 0, 360), angle('neigung', -STEEPEST, STEEPEST)]
  if (Number.isNaN(compass)) return refuse(labels.range('blick', 0, 360))
  if (Number.isNaN(pitch)) return refuse(labels.range('neigung', -STEEPEST, STEEPEST))

  const [aussen, bauteil, geschoss, punkt] = ['aussen', 'bauteil', 'geschoss', 'punkt'].map((key) => values.get(key) || null) as [string | null, string | null, string | null, string | null]
  const places = [aussen, bauteil, punkt].filter((p) => p !== null)
  if (places.length !== 1 || (geschoss !== null && punkt === null)) return refuse(labels.place)
  const common = { variant: values.get('variante') || null, compass, pitch }
  if (aussen !== null) {
    if (!Object.hasOwn(SIDES, aussen)) return refuse(labels.side(Object.keys(SIDES)))
    return { ok: true, value: { ...common, place: { aussen: aussen as SideName } } }
  }
  if (bauteil !== null) return { ok: true, value: { ...common, place: { bauteil } } }
  const point = punkt!.split(',').map(number)
  if (point.length !== 2 || !point.every((v) => Math.abs(v) <= FARTHEST)) return refuse(labels.point)
  const at = { punkt: point as Vec2 }
  return { ok: true, value: { ...common, place: geschoss === null ? at : { geschoss, ...at } } }
}

const towards = ([x, y]: Vec2, [toX, toY]: Vec2) => (Math.atan2(toY - y, toX - x) * 180) / Math.PI

/** The whole house from one side. */
function outsideView(world: World, side: SideName): View | null {
  const { house, neighbours, terrain } = world
  if (!house) return null
  const all = house.geschosse.flatMap((g) => g.umriss).map((p) => houseToWorld(house.lage, p))
  const box = bounds(all)
  const centre: Vec2 = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]
  const angle = ((90 - SIDES[side]) * Math.PI) / 180
  const out: Vec2 = [Math.cos(angle), Math.sin(angle)]
  // How far the house reaches to this side.
  const reach = Math.max(...all.map((p) => (p[0] - centre[0]) * out[0] + (p[1] - centre[1]) * out[1]))
  const height = roofSkin(house)?.ridge ?? house.geschosse.at(-1)!.hoehe_ok + OPEN_WALL_HEIGHT
  for (const before of BEFORE) {
    const spot: Vec2 = [centre[0] + out[0] * (reach + before), centre[1] + out[1] * (reach + before)]
    const at = world.settle({ x: spot[0], y: spot[1], feet: terrain(spot) })
    const behind = neighbours.some((n) => contains(n.outline, spot) || edges(n.outline).some(([a, b]) => crossing(spot, centre, a, b) !== null))
    if (behind || world.blocked(at)) continue
    // The middle between the foot of the house and its ridge, as they appear from here.
    const up = (level: number, away: number) => (Math.atan2(level - at.feet - EYES, away) * 180) / Math.PI
    const foot = terrain([centre[0] + out[0] * reach, centre[1] + out[1] * reach])
    return { ...at, heading: towards(spot, centre), pitch: (up(foot, before) + up(house.lage.ok_eg_nn + height, before + reach)) / 2 }
  }
  return null
}

/** A room from one of its corners; with a direction from the corner that has most of the room before it. */
function roomView(world: World, id: string, heading: number | null): Pose | null {
  const { house } = world
  const storey = house?.geschosse.find((g) => g.raeume.some((r) => r.id === id))
  if (!house || !storey) return null
  const { umriss } = storey.raeume.find((r) => r.id === id)!
  const middle = inside(umriss)
  const angle = heading === null ? 0 : ((heading - house.lage.drehung) * Math.PI) / 180
  const worth = (p: Vec2) => (heading === null ? distance(p, middle) : -(p[0] * Math.cos(angle) + p[1] * Math.sin(angle)))
  const feet = house.lage.ok_eg_nn + storey.hoehe_ok
  const spots = FROM_CORNER.flatMap((away) =>
    umriss
      .map((corner): Vec2 => {
        const t = Math.min(1, away / Math.max(distance(corner, middle), 1e-6))
        return [corner[0] + (middle[0] - corner[0]) * t, corner[1] + (middle[1] - corner[1]) * t]
      })
      .sort((a, b) => worth(b) - worth(a)),
  )
  for (const spot of spots) {
    if (!contains(umriss, spot) || wallHeight(house, storey, spot) < HEADROOM) continue
    const [x, y] = houseToWorld(house.lage, spot)
    const at = world.settle({ x, y, feet })
    if (Math.abs(at.feet - feet) > FLOOR_GAP || world.blocked(at)) continue
    return { ...at, heading: heading ?? towards(spot, middle) + house.lage.drehung }
  }
  return null
}

/** Where to stand and look; null when the place does not exist or cannot be reached. */
export function poseFor(world: World, { place, compass, pitch }: Viewpoint): View | null {
  const heading = compass === null ? null : 90 - compass
  const found: Pose | null = 'aussen' in place ? outsideView(world, place.aussen) : 'bauteil' in place ? (roomView(world, place.bauteil, heading) ?? visit(world, place)) : visit(world, place)
  if (!found) return null
  const storey = storeyAt(world, found)
  if (storey && wallHeight(world.house!, storey, worldToHouse(world.house!.lage, [found.x, found.y])) < HEADROOM) return null
  const own = 'pitch' in found ? (found as View).pitch : 0
  return { ...found, heading: heading ?? found.heading, pitch: pitch ?? Math.max(-STEEPEST, Math.min(STEEPEST, own)) }
}
