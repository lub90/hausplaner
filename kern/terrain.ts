import Delaunator from 'delaunator'
import { along, closestOnOutline, closestParameter, contains, distance, signedArea, type Vec2, type Vec3 } from './plane.ts'
import type { Plot } from './schema.ts'
import { runAlong, type Quad } from './surroundings.ts'

export type Terrain = (p: Vec2) => number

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
  layers: Layer[]
  /** Outlines with a vertical edge. */
  edges: { id: string; outline: Vec2[] }[]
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
  return {
    height: (p) => (edges.findLast((s) => contains(s.outline, p))?.inner ?? smooth)(p),
    layers: [
      { height: smooth, inside: null, outside: edges.map((s) => s.outline) },
      ...edges.map((s, i) => ({ height: s.inner, inside: s.outline, outside: edges.slice(i + 1).map((later) => later.outline) })),
    ],
    edges,
  }
}

/** Vertical faces between the two heights of the ground along each edge. The image starts at the height 0. */
export function stepFaces({ height, edges }: Ground): { id: string; faces: Quad[] }[] {
  const BESIDE = 0.002
  return edges.map(({ id, outline }) => {
    const outwards = signedArea(outline) > 0 ? 1 : -1
    let way = 0
    const faces = outline.flatMap((a, i): Quad[] => {
      const b = outline[(i + 1) % outline.length]!
      const length = distance(a, b)
      if (length < 2 * BESIDE) return []
      const [nx, ny] = [((b[1] - a[1]) / length) * outwards * BESIDE, ((a[0] - b[0]) / length) * outwards * BESIDE]
      const run = runAlong([a, b], Math.max(0.5, length / 200)).map(({ at, s }) => {
        // At the corners themselves both sides could lie in the same ground.
        const [x, y] = along(a, b, Math.min(1 - BESIDE / length, Math.max(BESIDE / length, s / length)))
        const [inner, outer] = [height([x - nx, y - ny]), height([x + nx, y + ny])]
        return { at, s: way + s, low: Math.min(inner, outer), high: Math.max(inner, outer) }
      })
      way += length
      return run.slice(1).flatMap((to, k) => {
        const from = run[k]!
        if (from.high - from.low < 0.02 && to.high - to.low < 0.02) return []
        return [{
          corners: [[...from.at, from.low], [...to.at, to.low], [...to.at, to.high], [...from.at, from.high]],
          uv: [[from.s, from.low], [to.s, to.low], [to.s, to.high], [from.s, from.high]],
        }]
      })
    })
    return { id, faces }
  })
}
