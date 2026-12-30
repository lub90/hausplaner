import { along, bounds, contains, type Vec2, type Vec3 } from './plane.ts'
import type { House, Roof } from './schema.ts'

type HeightAt = (p: Vec2) => number

interface RoofShape {
  box: ReturnType<typeof bounds>
  eaves: number
  slope: number
  ridgeAlongX: boolean
}

function shape(house: House): RoofShape | null {
  const roof = house.dach
  const storey = roof && house.geschosse.find((g) => g.id === roof.geschoss)
  if (!roof || !storey) return null
  return {
    box: bounds(storey.umriss),
    eaves: storey.hoehe_ok + roof.kniestock,
    slope: roof.form === 'flachdach' ? 0 : Math.tan((roof.neigung * Math.PI) / 180),
    ridgeAlongX: roof.firstrichtung === 'x',
  }
}

/** Slope lines that bound the roof from above: the underside is the lowest of them. */
function planes(house: House): HeightAt[] {
  const s = shape(house)
  if (!s) return []
  const { box, eaves, slope } = s
  const alongX: HeightAt[] = [(p) => eaves + (p[1] - box.minY) * slope, (p) => eaves + (box.maxY - p[1]) * slope]
  const alongY: HeightAt[] = [(p) => eaves + (p[0] - box.minX) * slope, (p) => eaves + (box.maxX - p[0]) * slope]
  if (house.dach!.form === 'walmdach') return [...alongX, ...alongY]
  return s.ridgeAlongX ? alongX : alongY
}

export interface Dormer {
  id: string
  /** Outer faces of front and cheeks, back to where the main roof reaches the same height. */
  outline: Vec2[]
  /** Along the ridge direction. */
  from: number
  to: number
  /** Distances from the outer face of the eaves wall: front, and place where the main roof is as high as the dormer. */
  front: number
  back: number
  wall: number
  toFloor: boolean
  /** Underside of its flat roof above the finished ground floor. */
  ceiling: number
  /** Point at a place along the ridge direction and a distance from the eaves wall. */
  at(u: number, v: number): Vec2
}

/** Point at a place along the ridge direction and a distance from the outer face of one eaves wall. */
function onSide({ box, ridgeAlongX }: RoofShape, side: 'klein' | 'gross') {
  const [low, high] = ridgeAlongX ? [box.minY, box.maxY] : [box.minX, box.maxX]
  return (u: number, v: number): Vec2 => {
    const across = side === 'klein' ? low + v : high - v
    return ridgeAlongX ? [u, across] : [across, u]
  }
}

export interface RoofPart {
  id: string
  kind: Roof['aufbauten'][number]['art']
  side: 'klein' | 'gross'
  /** Seen from above. Runs along the lower edge first, then along the upper one. */
  outline: [Vec2, Vec2, Vec2, Vec2]
  from: number
  to: number
  /** Level distances from the outer face of the eaves wall. */
  low: number
  high: number
  width: number
  length: number
  /** Of a chimney above the roof. */
  height: number
}

/** Solar panels, roof windows and chimneys. */
export function roofParts(house: House): RoofPart[] {
  const s = shape(house)
  if (!s || house.dach!.form !== 'satteldach') return []
  const start = s.ridgeAlongX ? s.box.minX : s.box.minY
  return house.dach!.aufbauten.map((part) => {
    const at = onSide(s, part.seite)
    const [from, to, low] = [start + part.abstand, start + part.abstand + part.breite, part.zurueck]
    const high = low + part.laenge * (part.art === 'schornstein' ? 1 : 1 / Math.hypot(1, s.slope))
    return {
      id: part.id, kind: part.art, side: part.seite, from, to, low, high, width: part.breite, length: part.laenge, height: part.hoehe,
      outline: [at(from, low), at(to, low), at(to, high), at(from, high)],
    }
  })
}

export function dormers(house: House): Dormer[] {
  const s = shape(house)
  if (!s || house.dach!.form !== 'satteldach') return []
  const { box, ridgeAlongX } = s
  const floor = s.eaves - house.dach!.kniestock
  return house.dach!.gauben.map((g) => {
    const start = ridgeAlongX ? box.minX : box.minY
    const at = onSide(s, g.seite)
    const [from, to] = [start + g.abstand, start + g.abstand + g.breite]
    const back = (g.hoehe - house.dach!.kniestock) / s.slope
    return {
      id: g.id, from, to, front: g.zurueck, back, wall: g.wandstaerke, toFloor: g.bis_boden, ceiling: floor + g.hoehe, at,
      outline: [at(from, g.zurueck), at(to, g.zurueck), at(to, back), at(from, back)],
    }
  })
}

/** Underside of the main roof, as if there were no dormers. */
export function mainUnderside(house: House): HeightAt | null {
  const all = planes(house)
  return all.length ? (p) => Math.min(...all.map((plane) => plane(p))) : null
}

/** Height of the ceiling under the roof above the finished ground floor; it equals the knee wall at the outer wall face. */
export function roofUnderside(house: House): HeightAt | null {
  const main = mainUnderside(house)
  const all = dormers(house)
  return main && ((p) => all.find((d) => contains(d.outline, p))?.ceiling ?? main(p))
}

/** The ceiling along a line, as [place from 0 to 1, height]. It jumps at the cheeks and fronts of dormers. */
export function roofProfile(house: House, a: Vec2, b: Vec2): Vec2[] {
  const main = mainUnderside(house)
  if (!main) return []
  const all = planes(house)
  const raised = dormers(house)
  const places = [0, 1]
  const cross = (start: number, end: number) => {
    if (start * end < 0) places.push(start / (start - end))
  }
  all.forEach((plane, i) => all.slice(i + 1).forEach((other) => cross(plane(a) - other(a), plane(b) - other(b))))
  for (const { outline } of raised) {
    const box = bounds(outline)
    for (const axis of [0, 1] as const) {
      const [low, high] = axis === 0 ? [box.minY, box.maxY] : [box.minX, box.maxX]
      for (const edge of axis === 0 ? [box.minX, box.maxX] : [box.minY, box.maxY]) {
        const t = (edge - a[axis]) / (b[axis] - a[axis])
        const other = along(a, b, t)[1 - axis]!
        if (t > 0 && t < 1 && other > low && other < high) places.push(t)
      }
    }
  }
  places.sort((x, y) => x - y)
  const profile: Vec2[] = []
  const add = (t: number, height: number) => {
    const last = profile.at(-1)
    if (!last || t - last[0] > 1e-9 || Math.abs(height - last[1]) > 1e-6) profile.push([t, height])
  }
  places.slice(1).forEach((end, i) => {
    const start = places[i]!
    if (end - start < 1e-9) return
    const dormer = raised.find((d) => contains(d.outline, along(a, b, (start + end) / 2)))
    for (const t of [start, end]) add(t, dormer ? dormer.ceiling : main(along(a, b, t)))
  })
  return profile
}

/** The same as `roofZone`, as if there were no dormers. */
export function mainZone(house: House, height: number): 'all' | 'none' | Vec2[] | null {
  const s = shape(house)
  if (!s) return null
  const { box, slope } = s
  const missing = height - s.eaves
  if (slope === 0) return missing <= 1e-9 ? 'all' : 'none'
  // Each slope reaches the height at this distance from its eaves; beyond the walls it goes on.
  const inset = missing / slope
  const far = 1e4
  const hip = house.dach!.form === 'walmdach'
  const [x, y] = [hip || !s.ridgeAlongX, hip || s.ridgeAlongX]
  const span = (cut: boolean, min: number, max: number) => (cut ? [Math.max(min + inset, -far), Math.min(max - inset, far)] as const : [-far, far] as const)
  const [x0, x1] = span(x, box.minX, box.maxX)
  const [y0, y1] = span(y, box.minY, box.maxY)
  return x0 >= x1 || y0 >= y1 ? 'none' : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}

/** Where the underside lies at least this high above the finished ground floor; null without a roof. Dormers count between their
 *  walls, or with these walls included. The outlines may overlap. */
export function roofZone(house: House, height: number, dormerWalls = false): 'all' | 'none' | Vec2[][] | null {
  const main = mainZone(house, height)
  if (main === null || main === 'all') return main
  const raised = dormers(house).filter((d) => d.ceiling >= height - 1e-9).map((d) => {
    if (dormerWalls) return d.outline
    const [from, to, front] = [d.from + d.wall, d.to - d.wall, d.front + d.wall]
    return [d.at(from, front), d.at(to, front), d.at(to, d.back), d.at(from, d.back)]
  })
  const all = [...(main === 'none' ? [] : [main]), ...raised]
  return all.length ? all : 'none'
}

/** Overhang at the eaves and at the gables with the small and the large coordinate. */
export function overhangs({ ueberstand, ueberstand_giebel }: Roof): { eaves: number; gables: [number, number]; largest: number } {
  const gables = ueberstand_giebel ?? [ueberstand, ueberstand]
  return { eaves: ueberstand, gables, largest: Math.max(ueberstand, ...gables) }
}

export interface RoofSkin {
  /** Heights of the outer skin above the finished ground floor: over the outer wall face, and at the highest line. */
  eaves: number
  ridge: number
  /** Degrees; 0 for a flat roof. */
  slope: number
}

/** Underside of the main roof at its highest line. */
export function ridgeHeight(house: House): number | null {
  const s = shape(house)
  const height = mainUnderside(house)
  return s && height ? height([(s.box.minX + s.box.maxX) / 2, (s.box.minY + s.box.maxY) / 2]) : null
}

export function roofSkin(house: House): RoofSkin | null {
  const s = shape(house)
  const ridge = ridgeHeight(house)
  if (!s || ridge === null) return null
  const slope = house.dach!.form === 'flachdach' ? 0 : house.dach!.neigung
  // `dicke` is measured across the roof, heights are vertical.
  const thickness = house.dach!.dicke / Math.cos((slope * Math.PI) / 180)
  return { eaves: s.eaves + thickness, ridge: ridge + thickness, slope }
}

/** Underside faces of the main roof including the overhang, not cut out at dormers, counterclockwise seen from above. */
export function roofFaces(house: House): Vec3[][] {
  const s = shape(house)
  const height = mainUnderside(house)
  if (!s || !height) return []
  const { eaves: o, gables: [first, last] } = overhangs(house.dach!)
  // Work with the ridge along the first axis; swap back at the end.
  const { box } = s
  const [u0, u1, v0, v1] = s.ridgeAlongX
    ? [box.minX - first, box.maxX + last, box.minY - o, box.maxY + o]
    : [box.minY - first, box.maxY + last, box.minX - o, box.maxX + o]
  const mid = (v0 + v1) / 2
  const at = (u: number, v: number): Vec3 => {
    const p: Vec2 = s.ridgeAlongX ? [u, v] : [v, u]
    return [p[0], p[1], height(p)]
  }
  const faces: Vec3[][] = []
  if (house.dach!.form === 'flachdach') {
    faces.push([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)])
  } else {
    const inset = house.dach!.form === 'walmdach' ? (v1 - v0) / 2 : 0
    const r0 = at(u0 + inset, mid)
    const r1 = at(u1 - inset, mid)
    faces.push([at(u0, v0), at(u1, v0), r1, r0], [at(u1, v1), at(u0, v1), r0, r1])
    if (inset > 0) faces.push([at(u0, v1), at(u0, v0), r0], [at(u1, v0), at(u1, v1), r1])
  }
  return s.ridgeAlongX ? faces : faces.map((f) => f.reverse())
}
