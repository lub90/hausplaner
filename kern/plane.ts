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

/** Whether two segments cross in their inner parts; touching does not count. */
export function crosses(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) => ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / (distance(p, q) || 1)
  const apart = (x: number, y: number) => Math.min(x, y) < -1e-6 && Math.max(x, y) > 1e-6
  return apart(side(a, b, c), side(a, b, d)) && apart(side(c, d, a), side(c, d, b))
}

/** All sides of an outline. */
export const edges = (outline: Vec2[]) => outline.map((a, i): [Vec2, Vec2] => [a, outline[(i + 1) % outline.length]!])

/** Whether sides cross or touch that are not neighbours. */
export function crossesItself(outline: Vec2[]): boolean {
  const points = outline.filter((p, i) => distance(p, outline.at(i - 1)!) > 1e-6)
  const sides = edges(points).map(([a, b]) => ({ a, b, box: bounds([a, b]) }))
  const near = 1e-6
  return sides.some(({ a, b, box }, i) =>
    sides.slice(i + 2).some(({ a: c, b: d, box: other }, j) => {
      if (i === 0 && j === sides.length - 3) return false
      if (box.minX > other.maxX + near || other.minX > box.maxX + near || box.minY > other.maxY + near || other.minY > box.maxY + near) return false
      return crosses(a, b, c, d) || [c, d].some((p) => distanceToSegment(a, b, p) < near) || [a, b].some((p) => distanceToSegment(c, d, p) < near)
    }),
  )
}

/** The middles of the parts into which the outline cuts a→b. */
export function middlesBetween(a: Vec2, b: Vec2, outline: Vec2[]): Vec2[] {
  const cuts = edges(outline).map(([c, d]) => crossing(a, b, c, d)).filter((t) => t !== null)
  const stops = [0, ...cuts, 1].sort((x, y) => x - y)
  return stops.slice(1).flatMap((t, i) => (t - stops[i]! > 1e-6 ? [along(a, b, (t + stops[i]!) / 2)] : []))
}

/** The outline without points that repeat or lie on a straight side (to a tenth of a millimetre). */
export function corners(outline: Vec2[]): Vec2[] {
  const left = [...outline]
  for (let i = 0; i < left.length && left.length > 3; ) {
    const [before, p, after] = [left.at(i - 1)!, left[i]!, left[(i + 1) % left.length]!]
    if (distanceToSegment(before, after, p) < 1e-4) {
      left.splice(i, 1)
      i = Math.max(0, i - 1)
    } else i++
  }
  return left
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

/** Whether two rectangles cover each other: there is no side with one of them before it and the other behind. */
export function overlap(a: Vec2[], b: Vec2[]): boolean {
  return ![...edges(a), ...edges(b)].some(([p, q]) => {
    const across = (r: Vec2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    const [one, two] = [a.map(across), b.map(across)]
    return Math.max(...one) <= Math.min(...two) || Math.max(...two) <= Math.min(...one)
  })
}

/** Degrees that turn a text along a→b where y points down, always readable from below or from the right. */
export function textTurn([ax, ay]: Vec2, [bx, by]: Vec2): number {
  const degrees = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
  return degrees > 89.9 ? degrees - 180 : degrees <= -90.1 ? degrees + 180 : degrees
}

/** A point inside the outline, also for angled rooms. */
export function inside(outline: Vec2[]): Vec2 {
  const box = bounds(outline)
  const centre: Vec2 = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]
  if (contains(outline, centre)) return centre
  const steps = Array.from({ length: 19 }, (_, i) => (i + 1) / 20)
  const points = steps.flatMap((s) => steps.map((t): Vec2 => [box.minX + (box.maxX - box.minX) * s, box.minY + (box.maxY - box.minY) * t]))
  return points.filter((p) => contains(outline, p)).sort((a, b) => distance(a, centre) - distance(b, centre))[0] ?? middle(outline)
}
