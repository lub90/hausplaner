export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

export const distance = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1])

export function signedArea(polygon: Vec2[]): number {
  let sum = 0
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!
    sum += a[0] * b[1] - b[0] * a[1]
  })
  return sum / 2
}

export function contains(polygon: Vec2[], [x, y]: Vec2): boolean {
  let inside = false
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  })
  return inside
}

/** Position along a→b (0 to 1) that is closest to p. */
export function closestParameter(a: Vec2, b: Vec2, p: Vec2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length2 = dx * dx + dy * dy
  if (length2 === 0) return 0
  return Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
}

export const along = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Where the segment c→d crosses a→b, as a position along a→b (0 to 1). */
export function crossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number | null {
  const [abx, aby, cdx, cdy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]]
  const det = abx * cdy - aby * cdx
  if (Math.abs(det) < 1e-12) return null
  const s = ((c[0] - a[0]) * cdy - (c[1] - a[1]) * cdx) / det
  const t = ((c[0] - a[0]) * aby - (c[1] - a[1]) * abx) / det
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? s : null
}

export const distanceToSegment = (a: Vec2, b: Vec2, p: Vec2) => distance(along(a, b, closestParameter(a, b, p)), p)

export const distanceToOutline = (polygon: Vec2[], p: Vec2) =>
  Math.min(...polygon.map((a, i) => distanceToSegment(a, polygon[(i + 1) % polygon.length]!, p)))

export function closestOnOutline(polygon: Vec2[], p: Vec2): Vec2 {
  const points = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!
    return along(a, b, closestParameter(a, b, p))
  })
  return points.reduce((best, point) => (distance(point, p) < distance(best, p) ? point : best))
}

/** Middle of the corners. */
export const middle = (polygon: Vec2[]): Vec2 => [
  polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length,
  polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length,
]

/** Rectangle around the segment a→b. */
export function strip(a: Vec2, b: Vec2, width: number): Vec2[] {
  const length = distance(a, b)
  const nx = ((a[1] - b[1]) / length) * (width / 2)
  const ny = ((b[0] - a[0]) / length) * (width / 2)
  return [
    [a[0] - nx, a[1] - ny],
    [b[0] - nx, b[1] - ny],
    [b[0] + nx, b[1] + ny],
    [a[0] + nx, a[1] + ny],
  ]
}

export function bounds(points: readonly (readonly number[])[]) {
  const xs = points.map((p) => p[0]!)
  const ys = points.map((p) => p[1]!)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** An axis-parallel rectangle, given as four corners in order. */
export function isRectangle(polygon: Vec2[]): boolean {
  if (polygon.length !== 4) return false
  const b = bounds(polygon)
  const area = (b.maxX - b.minX) * (b.maxY - b.minY)
  return area > 0 && Math.abs(Math.abs(signedArea(polygon)) - area) < 1e-6
}
