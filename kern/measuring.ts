import type { Vec3 } from './plane.ts'

// Measuring between two points. Snapping works in any axes; only `span` needs z to point up.

export interface Span {
  length: number
  /** Horizontal distance. */
  across: number
  /** Difference in height. */
  rise: number
}

export function span(a: Vec3, b: Vec3): Span {
  const [x, y, z] = less(b, a)
  return { length: Math.hypot(x, y, z), across: Math.hypot(x, y), rise: Math.abs(z) }
}

/** From the eye through the pointer; `way` has length 1. */
export interface Ray {
  from: Vec3
  way: Vec3
}

/** A place on a surface; `normal` has length 1 and faces the viewer. */
export interface Surface {
  point: Vec3
  normal: Vec3
}

export interface Snap {
  point: Vec3
  /** `square`: at right angles to the first surface. */
  kind: 'corner' | 'edge' | 'square'
}

/** Closer to the eye than this, nothing can be aimed at. */
const NEAR = 0.01
/** Surfaces that run nearly along the line at right angles have no clear distance. */
const LEAST_SLOPE = 0.2

const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const onward = (a: Vec3, way: Vec3, t: number): Vec3 => [a[0] + way[0] * t, a[1] + way[1] * t, a[2] + way[2] * t]

/** Where a point is seen: how far ahead, and its place beside the ray at a distance of 1. */
function seen({ from, way }: Ray, p: Vec3) {
  const v = less(p, from)
  const ahead = dot(v, way)
  const beside = onward(v, way, -ahead)
  return { ahead, at: beside.map((c) => c / ahead) as Vec3 }
}

/** Tangent of the angle between the ray and a point; Infinity behind the viewer. */
function off(ray: Ray, p: Vec3) {
  const { ahead, at } = seen(ray, p)
  return ahead < NEAR ? Infinity : Math.hypot(...at)
}

/** The place of an edge that is seen closest to the ray. */
function nearestOn(ray: Ray, [a, b]: [Vec3, Vec3]): Vec3 | null {
  const ab = less(b, a)
  const [first, last] = [seen(ray, a).ahead, seen(ray, b).ahead]
  if (Math.max(first, last) < NEAR) return null
  // Only the part in front of the viewer.
  const cut = (NEAR - first) / (last - first)
  const [start, end] = [first < NEAR ? onward(a, ab, cut) : a, last < NEAR ? onward(a, ab, cut) : b]
  const [p, q] = [seen(ray, start), seen(ray, end)]
  const pq = less(q.at, p.at)
  const long = dot(pq, pq)
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, -dot(p.at, pq) / long))
  // Back from the picture to the edge: what is far away looks shorter.
  return onward(start, less(end, start), (t * p.ahead) / (q.ahead + t * (p.ahead - q.ahead)))
}

/** Where the line at right angles to the first surface meets the surface under the pointer. */
function square(start: Surface, hit: Surface): Vec3 | null {
  const slope = dot(start.normal, hit.normal)
  if (Math.abs(slope) < LEAST_SLOPE) return null
  const t = dot(less(hit.point, start.point), hit.normal) / slope
  return t < 1e-3 ? null : onward(start.point, start.normal, t)
}

/**
 * Places near the pointer that it may snap to, best first: corners and the right angle by their distance, then edges.
 * `reach` is the tangent of the largest angle beside the ray.
 */
export function snaps(ray: Ray, hit: Surface, edges: readonly [Vec3, Vec3][], start: Surface | null, reach: number): Snap[] {
  const within = (found: Snap[]) =>
    found
      .map((snap) => ({ snap, off: off(ray, snap.point) }))
      .filter((s) => s.off <= reach)
      .sort((a, b) => a.off - b.off)
      .map((s) => s.snap)
  const corners = new Map(edges.flat().map((p) => [p.map((v) => v.toFixed(4)).join(' '), p]))
  const opposite = start && square(start, hit)
  return [
    ...within([
      ...[...corners.values()].map((point): Snap => ({ kind: 'corner', point })),
      ...(opposite ? [{ kind: 'square', point: opposite } as const] : []),
    ]),
    ...within(edges.flatMap((edge): Snap[] => {
      const point = nearestOn(ray, edge)
      return point ? [{ kind: 'edge', point }] : []
    })),
  ]
}
