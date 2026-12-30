import Delaunator from 'delaunator'
import { along, closestOnOutline, closestParameter, contains, distance, distanceToOutline, type Vec2, type Vec3 } from './plane.ts'
import type { Plot } from './schema.ts'
import { runAlong, type Quad } from './surroundings.ts'

export type Terrain = (p: Vec2) => number

/** Whether a place lies between the height points, so that its height is measured and not assumed. */
export function measuredArea(points: Vec3[]): (p: Vec2) => boolean {
  const outline = [...Delaunator.from(points).hull].map((i): Vec2 => [points[i]![0], points[i]![1]])
  return (p) => contains(outline, p) || distanceToOutline(outline, p) < 0.001
}

/** Linear inside the triangles between the points; outside them the height of the closest edge point. */
export function createTerrain(points: Vec3[]): Terrain | null {
  const { triangles, hull } = Delaunator.from(points)
  if (triangles.length === 0) return null

  return (p) => {
    for (let i = 0; i < triangles.length; i += 3) {
      const a = points[triangles[i]!]!
      const b = points[triangles[i + 1]!]!
      const c = points[triangles[i + 2]!]!
      const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
      const v = ((p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1])) / det
      const w = ((b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1])) / det
      if (v >= -1e-9 && w >= -1e-9 && v + w <= 1 + 1e-9) return a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2])
    }
    let best = { distance: Infinity, height: 0 }
    hull.forEach((index, i) => {
      const a = points[index]!
      const b = points[hull[(i + 1) % hull.length]!]!
      const from: Vec2 = [a[0], a[1]]
      const to: Vec2 = [b[0], b[1]]
      const t = closestParameter(from, to, p)
      const d = distance(along(from, to, t), p)
      if (d < best.distance) best = { distance: d, height: a[2] + t * (b[2] - a[2]) }
    })
    return best.height
  }
}

/** Ground that is drawn in one piece: only within `inside` and nowhere within `outside`. */
export interface Layer {
  height: Terrain
  inside: Vec2[] | null
  outside: Vec2[][]
}

export interface Ground {
  height: Terrain
  /** Whether the height is known here; elsewhere `height` assumes the closest one. */
  measured(p: Vec2): boolean
  /** The one piece of ground at a place; it also tells its height on its border, where the next piece begins. */
  surface(p: Vec2): Terrain
  layers: Layer[]
  /** Outlines with a vertical edge. */
  edges: { id: string; outline: Vec2[] }[]
  slopes: { outline: Vec2[]; slope: number }[]
}

/** The surveyed ground with its steps: first those with a slope, then those with a vertical edge; later ones win. */
export function createGround(plot: Pick<Plot, 'gelaende_hoehenpunkte' | 'gelaende_stufen'>): Ground | null {
  const natural = createTerrain(plot.gelaende_hoehenpunkte)
  if (!natural) return null
  const steps = plot.gelaende_stufen.map((s) => {
    const inner = createTerrain(s.umriss)
    if (!inner) throw new Error('plot was not validated')
    return { id: s.id, slope: s.boeschung, inner, outline: s.umriss.map(([x, y]): Vec2 => [x, y]) }
  })

  const smooth = steps.filter((s) => s.slope > 0).reduce<Terrain>(
    (before, { outline, inner, slope }) => (p) => {
      if (contains(outline, p)) return inner(p)
      const edge = closestOnOutline(outline, p)
      const part = distance(edge, p) / slope
      if (part >= 1) return before(p)
      return inner(edge) * (1 - part) + before(p) * part
    },
    natural,
  )
  const edges = steps.filter((s) => s.slope === 0)
  const surveyed = measuredArea(plot.gelaende_hoehenpunkte)
  const surface = (p: Vec2) => edges.findLast((s) => contains(s.outline, p))?.inner ?? smooth
  return {
    height: (p) => surface(p)(p),
    measured: (p) => surveyed(p) || steps.some((s) => contains(s.outline, p)),
    surface,
    layers: [
      { height: smooth, inside: null, outside: edges.map((s) => s.outline) },
      ...edges.map((s, i) => ({ height: s.inner, inside: s.outline, outside: edges.slice(i + 1).map((later) => later.outline) })),
    ],
    edges,
    slopes: steps.filter((s) => s.slope > 0),
  }
}

/** Places along a→b, in metres from a, where an outline meets the line. */
function meetings(a: Vec2, b: Vec2, outline: Vec2[]): number[] {
  const length = distance(a, b)
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const points = outline.map(([x, y]) => ({ s: (x - a[0]) * ux + (y - a[1]) * uy, side: (y - a[1]) * ux - (x - a[0]) * uy }))
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length]!
    if (Math.abs(p.side) < 0.001) return [p.s]
    return p.side * q.side < 0 ? [p.s + ((q.s - p.s) * p.side) / (p.side - q.side)] : []
  })
}

/** Vertical faces between the two heights of the ground along each edge. The image starts at the height 0. */
export function stepFaces({ surface, edges, slopes }: Ground): { id: string; faces: Quad[] }[] {
  // More than the distance up to which two edges count as one: the ground of a gap between them is not wanted.
  const BESIDE = 0.002
  // Narrow slopes need shorter pieces.
  const piece = Math.max(0.05, Math.min(0.5, ...slopes.map((s) => s.slope / 4)))
  return edges.map(({ id, outline }, index) => {
    const later = edges.slice(index + 1).map((e) => e.outline)
    const others = edges.filter((_, i) => i !== index).map((e) => e.outline)
    let way = 0
    const faces = outline.flatMap((a, i): Quad[] => {
      const b = outline[(i + 1) % outline.length]!
      const length = distance(a, b)
      if (length === 0) return []
      const start = way
      way += length
      const [nx, ny] = [((b[1] - a[1]) / length) * BESIDE, ((a[0] - b[0]) / length) * BESIDE]
      // Where another step begins, the ground beside the edge jumps. Between two such stops each side is one piece of ground.
      const stops = [0, length, ...[...others, ...slopes.map((s) => s.outline)].flatMap((other) => meetings(a, b, other))].filter((s) => s >= 0 && s <= length).sort((s, t) => s - t)
      return stops.slice(1).flatMap((end, k): Quad[] => {
        const begin = stops[k]!
        if (end - begin < 0.001) return []
        // A common edge belongs to the later step.
        const half = along(a, b, (begin + end) / 2 / length)
        if (later.some((other) => distanceToOutline(other, half) < 0.001)) return []
        const grounds = [surface([half[0] - nx, half[1] - ny]), surface([half[0] + nx, half[1] + ny])]
        const run = runAlong([along(a, b, begin / length), along(a, b, end / length)], Math.max(piece, length / 200)).map(({ at, s }) => {
          const sides = grounds.map((ground) => ground(at))
          return { at, s: start + begin + s, low: Math.min(...sides), high: Math.max(...sides) }
        })
        return run.slice(1).flatMap((to, j) => {
          const from = run[j]!
          if (from.high - from.low < 0.02 && to.high - to.low < 0.02) return []
          return [{
            corners: [[...from.at, from.low], [...to.at, to.low], [...to.at, to.high], [...from.at, from.high]],
            uv: [[from.s, from.low], [to.s, to.low], [to.s, to.high], [from.s, from.high]],
          }]
        })
      })
    })
    return { id, faces }
  })
}
