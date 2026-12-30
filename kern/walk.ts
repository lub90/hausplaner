import { furnitureOutline } from './furniture.ts'
import { houseToWorld, landings, platforms, slabs, stairHeight, stairRuns, wallShapes, worldToHouse } from './house.ts'
import { along, closestOnOutline, contains, distance, distanceToOutline, middle, strip, type Vec2 } from './plane.ts'
import { roofUnderside } from './roof.ts'
import type { House, Plot } from './schema.ts'
import { createGround, measuredArea, type Ground, type Terrain } from './terrain.ts'

/** Highest edge a walker climbs without stairs. */
const STEP = 0.6
export const BODY = 1.7
/** Lowest place under a roof where someone still walks, bent over. */
const CROUCH = 1
const RADIUS = 0.22
const MOVE = 0.1
const UNKNOWN_HEIGHT = 3
const SOLID = -1e6

export interface Position {
  x: number
  y: number
  /** Height of the feet above sea level. */
  feet: number
}

export interface Pose extends Position {
  /** Viewing direction in degrees, counterclockwise from east. */
  heading: number
}

export interface Neighbour {
  name: string
  outline: Vec2[]
  /** Place on the outline closest to the middle of the plot. */
  front: Vec2
  base: number
  /** Highest ground at the corners; heights of the building count from here. */
  ground: number
  top: number
  certainty: 'known' | 'estimated' | 'unknown'
}

export interface World {
  plot: Plot
  house: House | null
  /** Height of the ground, with its steps. */
  terrain: Terrain
  soil: Ground
  /** Whether the height of the ground is known here; elsewhere `terrain` assumes the closest one. */
  measured(p: Vec2): boolean
  neighbours: Neighbour[]
  /** Areas where the ground is dug out down to `below`, in world coordinates. */
  pits: { outline: Vec2[]; below: number }[]
  blocked(at: Position): boolean
  move(from: Position, by: Vec2): Position
  /** Height of the roof above the head, Infinity without one. Above sea level. */
  ceiling(at: Position): number
  /** Same place, on the floor closest to the feet. */
  settle(at: Position): Position
}

export function createWorld(plot: Plot, house: House | null): World {
  const soil = createGround(plot)
  if (!soil) throw new Error('plot was not validated')
  const terrain = soil.height

  const zero = house?.lage.ok_eg_nn ?? 0
  const floors = house ? slabs(house) : []
  const terraces = house ? platforms(house) : []
  const outbuildings = house?.aussen.nebengebaeude ?? []
  const rests = house ? landings(house) : []
  const roof = house && roofUnderside(house)
  const stairs = house ? stairRuns(house).map((run) => ({ run, outline: strip(run.von, run.bis, run.width) })) : []
  // Parts that stand on the roof are above the way; the head room counts there.
  const walls = house ? wallShapes(house).filter((w) => !w.bottom) : []
  const furniture = (house?.geschosse ?? []).flatMap((storey) =>
    storey.moebel.map((f) => ({ outline: furnitureOutline(f), bottom: zero + storey.hoehe_ok + f.unterkante, height: f.hoehe })),
  )
  const toHouse = (p: Vec2): Vec2 => (house ? worldToHouse(house.lage, p) : p)
  const toWorld = (outline: Vec2[]) => outline.map((p) => houseToWorld(house!.lage, p))

  const pits = [
    // The lowest storey and terraces are solid down to the soil, so there is no ground inside them at all.
    ...floors.map((f, i) => ({ local: f.outline, below: i === 0 ? SOLID : zero + f.bottom })),
    ...terraces.map((t) => ({ local: t.umriss, below: SOLID })),
  ]

  const neighbours = plot.nachbargebaeude.map((b): Neighbour => {
    const ground = b.grundriss.map(terrain)
    const highest = Math.max(...ground)
    return {
      name: b.name,
      outline: b.grundriss,
      front: closestOnOutline(b.grundriss, middle(plot.grundstueck.grenze)),
      base: Math.min(...ground),
      ground: highest,
      top: highest + (b.hoehe_m ?? UNKNOWN_HEIGHT),
      certainty: b.hoehe_m === null ? 'unknown' : b.hoehe_geschaetzt ? 'estimated' : 'known',
    }
  })

  /** Ground level, or null where it is dug out. */
  function ground(p: Vec2, local: Vec2): number | null {
    const height = terrain(p)
    return pits.some((pit) => height > pit.below && contains(pit.local, local)) ? null : height
  }

  function floorsAt(p: Vec2): number[] {
    const local = toHouse(p)
    const level = ground(p, local)
    return [
      ...(level === null ? [] : [level]),
      ...floors
        .filter((f) => contains(f.outline, local) && !f.holes.some((hole) => contains(hole, local)))
        .map((f) => zero + f.top),
      ...terraces.filter((t) => contains(t.umriss, local)).map((t) => zero + t.hoehe_ok),
      ...rests.filter((r) => contains(r.outline, local)).map((r) => zero + r.height),
      ...stairs.filter((s) => contains(s.outline, local)).map((s) => zero + stairHeight(s.run, local)),
    ]
  }

  function wallBlocks(local: Vec2, feet: number): boolean {
    return walls.some(({ storey, wall, length, before, after, top, openings }) => {
      const floor = zero + storey.hoehe_ok
      const upper = floor + Math.max(...top.map((t) => t[1]))
      if (upper <= feet + STEP || floor >= feet + BODY) return false
      const ux = (wall.bis[0] - wall.von[0]) / length
      const uy = (wall.bis[1] - wall.von[1]) / length
      const dx = local[0] - wall.von[0]
      const dy = local[1] - wall.von[1]
      const s = dx * ux + dy * uy
      const across = Math.max(0, Math.abs(dy * ux - dx * uy) - wall.staerke / 2)
      if (across >= RADIUS) return false
      const passages = openings
        .filter((o) => o.art !== 'fenster' && floor + o.bruestung <= feet + STEP)
        .sort((a, b) => a.abstand - b.abstand)
      let start = -before
      for (const end of [...passages.map((o) => o.abstand), length + after]) {
        const outside = Math.max(start - s, 0, s - end)
        if (end > start && Math.hypot(outside, across) < RADIUS) return true
        const passage = passages.find((o) => o.abstand === end)
        if (passage) start = passage.abstand + passage.breite
      }
      return false
    })
  }

  function ceiling({ x, y, feet }: Position): number {
    const top = floors.at(-1)
    const local = toHouse([x, y])
    if (!top || !roof || feet < zero + top.top - STEP || !contains(top.outline, local)) return Infinity
    return zero + roof(local)
  }

  function outbuildingBlocks(local: Vec2, feet: number): boolean {
    return outbuildings.some((b) => {
      const [floor, under] = [zero + b.hoehe_ok, zero + b.hoehe_ok + b.hoehe]
      const roofInTheWay = under < feet + BODY && under + b.dachstaerke > feet + STEP && contains(b.umriss, local)
      const reach = (width: number) => width / 2 + RADIUS
      const beside = under > feet + STEP && floor < feet + BODY
      return roofInTheWay || (beside && b.stuetzen.some((p) => distance(p.ort, local) < reach(p.breite)))
    })
  }

  function blocked({ x, y, feet }: Position, furnished = true): boolean {
    const p: Vec2 = [x, y]
    const local = toHouse(p)
    if (neighbours.some((n) => contains(n.outline, p) || distanceToOutline(n.outline, p) < RADIUS)) return true
    const level = ground(p, local)
    if (level !== null && level > feet + STEP) return true
    const inTheWay = floors.some((f, i) => {
      // The lowest storey and terraces stand on solid ground, other slabs float.
      const bottom = i === 0 ? -Infinity : zero + f.bottom
      return (
        zero + f.top > feet + STEP &&
        bottom < feet + BODY &&
        contains(f.outline, local) &&
        !f.holes.some((hole) => contains(hole, local))
      )
    })
    if (inTheWay) return true
    if (terraces.some((t) => zero + t.hoehe_ok > feet + STEP && contains(t.umriss, local))) {
      // Unless a stair runs up here.
      if (!stairs.some((s) => contains(s.outline, local))) return true
    }
    if (ceiling({ x, y, feet }) < feet + CROUCH) return true
    // Low things one steps over, high ones hang above the head.
    const byFurniture = furnished && furniture.some(
      ({ outline, bottom, height }) =>
        bottom + height > feet + STEP && bottom < feet + BODY && (contains(outline, local) || distanceToOutline(outline, local) < RADIUS),
    )
    return byFurniture || outbuildingBlocks(local, feet) || wallBlocks(local, feet)
  }

  const inStairwell = (p: Vec2) => floors.some((f) => f.holes.some((hole) => contains(hole, toHouse(p))))

  function step(from: Position, by: Vec2): Position {
    // Furniture or a wall may appear where one stands. Then one may leave, but furniture opens no way through walls.
    const inFurniture = blocked(from)
    const stuck = inFurniture && blocked(from, false)
    // Blocked ahead: try to slide along the obstacle.
    for (const degrees of [0, 20, -20, 40, -40, 60, -60, 80, -80]) {
      const c = Math.cos((degrees * Math.PI) / 180)
      const s = Math.sin((degrees * Math.PI) / 180)
      const x = from.x + (by[0] * c - by[1] * s) * c
      const y = from.y + (by[0] * s + by[1] * c) * c
      if (!stuck && blocked({ x, y, feet: from.feet }, !inFurniture)) continue
      const reachable = floorsAt([x, y]).filter((height) => height <= from.feet + STEP)
      const feet = reachable.length ? Math.max(...reachable) : from.feet
      // Railings keep people from falling into a stairwell or beside a flight.
      if (!stuck && feet < from.feet - STEP && inStairwell([x, y])) continue
      return { x, y, feet }
    }
    return from
  }

  return {
    plot,
    house,
    terrain,
    soil,
    measured: soil.measured,
    neighbours,
    pits: pits.map((pit) => ({ outline: toWorld(pit.local), below: pit.below })),
    blocked: (at) => blocked(at),
    ceiling,
    move(from, by) {
      const parts = Math.max(1, Math.ceil(Math.hypot(...by) / MOVE))
      let at = from
      for (let i = 0; i < parts; i++) at = step(at, [by[0] / parts, by[1] / parts])
      return at
    },
    settle(at) {
      const heights = floorsAt([at.x, at.y]).sort((a, b) => Math.abs(a - at.feet) - Math.abs(b - at.feet))
      return { ...at, feet: heights[0] ?? at.feet }
    },
  }
}

/** Outside the first outer door, looking at it; without one in the middle of the plot. */
export function startPose(world: World): Pose {
  const { house, terrain, plot } = world
  if (house) {
    // Storeys near the entrance level first.
    const storeys = [...house.geschosse].sort((a, b) => Math.abs(a.hoehe_ok) - Math.abs(b.hoehe_ok))
    for (const storey of storeys) {
      for (const door of storey.oeffnungen.filter((o) => o.art === 'tuer')) {
        const wall = storey.waende.find((w) => w.id === door.wand)
        // Doors in dormers lead onto the roof.
        if (!wall) continue
        const length = distance(wall.von, wall.bis)
        const centre = along(wall.von, wall.bis, (door.abstand + door.breite / 2) / length)
        const normal: Vec2 = [(wall.bis[1] - wall.von[1]) / length, (wall.von[0] - wall.bis[0]) / length]
        const outward = ([1, -1] as const).find(
          (side) => !contains(storey.umriss, [centre[0] + normal[0] * side * wall.staerke, centre[1] + normal[1] * side * wall.staerke]),
        )
        if (!outward) continue
        const target = houseToWorld(house.lage, centre)
        for (let away = 7; away >= 1; away -= 0.5) {
          const [x, y] = houseToWorld(house.lage, [
            centre[0] + normal[0] * outward * away,
            centre[1] + normal[1] * outward * away,
          ])
          const at = world.settle({ x, y, feet: terrain([x, y]) })
          if (world.blocked(at)) continue
          return { ...at, heading: (Math.atan2(target[1] - y, target[0] - x) * 180) / Math.PI }
        }
      }
    }
  }
  const [x, y] = middle(plot.grundstueck.grenze)
  return { ...world.settle({ x, y, feet: terrain([x, y]) }), heading: 0 }
}
