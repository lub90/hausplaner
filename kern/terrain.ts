import Delaunator from 'delaunator'
import { along, closestParameter, contains, distance, distanceToOutline, type Vec2, type Vec3 } from './plane.ts'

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
