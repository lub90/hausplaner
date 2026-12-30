import { bounds, type Vec2, type Vec3 } from './plane.ts'
import type { House } from './schema.ts'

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

/** Height of the rafters' underside above the finished ground floor; it equals the knee wall at the outer wall face. */
export function roofUnderside(house: House): HeightAt | null {
  const all = planes(house)
  return all.length ? (p) => Math.min(...all.map((plane) => plane(p))) : null
}

/** Places between a and b (0 to 1) where the underside changes its slope. */
export function roofBreaks(house: House, a: Vec2, b: Vec2): number[] {
  const all = planes(house)
  const breaks: number[] = []
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const start = all[i]!(a) - all[j]!(a)
      const end = all[i]!(b) - all[j]!(b)
      if (start * end < 0) breaks.push(start / (start - end))
    }
  }
  return breaks.sort((x, y) => x - y)
}

/** Where the underside lies at least this high above the finished ground floor; null without a roof. */
export function roofZone(house: House, height: number): 'all' | 'none' | Vec2[] | null {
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

export interface RoofSkin {
  /** Heights of the outer skin above the finished ground floor: over the outer wall face, and at the highest line. */
  eaves: number
  ridge: number
  /** Degrees; 0 for a flat roof. */
  slope: number
}

export function roofSkin(house: House): RoofSkin | null {
  const s = shape(house)
  const height = roofUnderside(house)
  if (!s || !height) return null
  const slope = house.dach!.form === 'flachdach' ? 0 : house.dach!.neigung
  // `dicke` is measured across the roof, heights are vertical.
  const thickness = house.dach!.dicke / Math.cos((slope * Math.PI) / 180)
  const middle: Vec2 = [(s.box.minX + s.box.maxX) / 2, (s.box.minY + s.box.maxY) / 2]
  return { eaves: s.eaves + thickness, ridge: height(middle) + thickness, slope }
}

/** Underside faces including the overhang, counterclockwise seen from above. */
export function roofFaces(house: House): Vec3[][] {
  const s = shape(house)
  const height = roofUnderside(house)
  if (!s || !height) return []
  const o = house.dach!.ueberstand
  // Work with the ridge along the first axis; swap back at the end.
  const { box } = s
  const [u0, u1, v0, v1] = s.ridgeAlongX
    ? [box.minX - o, box.maxX + o, box.minY - o, box.maxY + o]
    : [box.minY - o, box.maxY + o, box.minX - o, box.maxX + o]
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
