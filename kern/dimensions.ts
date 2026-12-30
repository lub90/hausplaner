import { splitBy, type Piece } from './area.ts'
import { furnitureOutline } from './furniture.ts'
import { wallOutlines } from './house.ts'
import type { FloorPlan } from './plan.ts'
import { bounds, distance, distanceToOutline, edges, type Vec2 } from './plane.ts'
import { mainUnderside } from './roof.ts'
import type { Furniture, House, Storey } from './schema.ts'

// Clear dimensions inside a storey, in metres in house coordinates. Drawing them is up to web/drawing.ts.

/** A measured line. */
export interface Span {
  from: Vec2
  to: Vec2
  length: number
}

export const FURNITURE_SIDES = ['front', 'right', 'back', 'left'] as const
/** Distance per side, as seen by someone standing in front of it. Null: nothing stands there. */
export type Gaps = Record<(typeof FURNITURE_SIDES)[number], Span | null>

/** Anything narrower comes from walls that miss each other by a little. */
const SLIVER = 0.05
const SAME = 1e-6
/** Distance of a dimension from the beginning of its section. */
const ASIDE = 0.35

/** Coordinates turned by an angle. */
function frame(angle: number) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  return {
    to: ([x, y]: Vec2): Vec2 => [x * c + y * s, y * c - x * s],
    back: ([u, v]: Vec2): Vec2 => [u * c - v * s, u * s + v * c],
  }
}
type Frame = ReturnType<typeof frame>

const span = (from: Vec2, to: Vec2): Span => ({ from, to, length: distance(from, to) })

/** What the walls leave free. Openings do not matter: a wall with a door is still a wall. */
function areasOf(house: House, storey: Storey): { walls: Vec2[][]; areas: Piece[] } {
  if (!storey.waende.length) return { walls: [], areas: [] }
  const walls = wallOutlines(house, storey).map((w) => w.outline)
  return { walls, areas: splitBy(storey.umriss, walls) }
}

/** The direction most of the sides run in, or at right angles to. */
function mainAngle({ outline, holes }: Piece): number {
  const found = new Map<number, { total: number; longest: number; angle: number }>()
  for (const [a, b] of [outline, ...holes].flatMap(edges)) {
    const [length, angle] = [distance(a, b), Math.atan2(b[1] - a[1], b[0] - a[0])]
    // Tenths of a degree, the same for all four directions of a rectangle.
    const key = ((Math.round((angle * 1800) / Math.PI) % 900) + 900) % 900
    const { total, longest, angle: before } = found.get(key) ?? { total: 0, longest: 0, angle }
    found.set(key, { total: total + length, longest: Math.max(longest, length), angle: length > longest ? angle : before })
  }
  return [...found.values()].reduce((best, next) => (next.total > best.total + SAME ? next : best)).angle
}

/** A side of a section: its u at the beginning and at the end. */
type Side = [number, number]
interface Section {
  v: [number, number]
  left: Side
  right: Side
}

const at = ([a, b]: Side, [v0, v1]: [number, number], v: number) => a + ((b - a) * (v - v0)) / (v1 - v0)
const straight = (side: Side) => Math.abs(side[0] - side[1]) < SAME
/** Whether the side goes on in the next section without a bend or a step. */
const continues = (a: Section, b: Section, side: 'left' | 'right') =>
  Math.abs(a[side][1] - b[side][0]) < SAME &&
  Math.abs((a[side][1] - a[side][0]) * (b.v[1] - b.v[0]) - (b[side][1] - b[side][0]) * (a.v[1] - a.v[0])) < SAME

/** Joins neighbouring sections whose given sides go on. */
function join(sections: Section[], sides: ('left' | 'right')[]): Section[] {
  const done: Section[] = []
  for (const next of sections) {
    const last = done.find((s) => Math.abs(s.v[1] - next.v[0]) < SAME && sides.every((side) => continues(s, next, side)))
    if (last) Object.assign(last, { v: [last.v[0], next.v[1]], left: [last.left[0], next.left[1]], right: [last.right[0], next.right[1]] })
    else done.push({ ...next })
  }
  return done.filter((s) => s.v[1] - s.v[0] > SLIVER)
}

/** Cuts an area at its corners into sections that lie between one side on the left and one on the right. */
function sectionsOf({ outline, holes }: Piece, { to }: Frame): Section[] {
  const sides = [outline, ...holes].flatMap((ring) => edges(ring.map(to))).map(([a, b]) => (a[1] < b[1] ? [a, b] : [b, a]) as [Vec2, Vec2])
  const levels = sides.flatMap(([a, b]) => [a[1], b[1]]).sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1]! > SAME)
  return levels.slice(1).flatMap((v1, i): Section[] => {
    const v0 = levels[i]!
    const crossing = sides
      .filter(([a, b]) => a[1] < v0 + SAME && b[1] > v1 - SAME && b[1] - a[1] > SAME)
      .map(([a, b]): Side => [at([a[0], b[0]], [a[1], b[1]], v0), at([a[0], b[0]], [a[1], b[1]], v1)])
      .sort((p, q) => p[0] + p[1] - q[0] - q[1])
    return crossing.flatMap((left, k) => (k % 2 === 0 && crossing[k + 1] ? [{ v: [v0, v1], left, right: crossing[k + 1]! }] : []))
  })
}

/** Clear widths between walls in both directions, one for each section; two where a wall is slanted, at both of its ends. */
export function clearSpans(house: House, storey: Storey): Span[] {
  const { walls, areas } = areasOf(house, storey)
  const onWall = (p: Vec2) => walls.some((w) => distanceToOutline(w, p) < 0.001)
  return areas.flatMap((area) => {
    const angle = mainAngle(area)
    return [angle, angle + Math.PI / 2].flatMap((turn) => {
      const f = frame(turn)
      return join(sectionsOf(area, f), ['left', 'right']).flatMap(({ v, left, right }) => {
        const places = straight(left) && straight(right) ? [v[0] + Math.min(ASIDE, (v[1] - v[0]) / 2)] : v
        return places.map((p) => span(f.back([at(left, v, p), p]), f.back([at(right, v, p), p])))
      })
    })
  }).filter((s) => s.length > SLIVER && onWall(s.from) && onWall(s.to))
}

/** Horizontal distances from the wall surface on the low side of the roof to the lines of equal clear height. */
export function heightSpans(house: House, storey: Storey, heights: FloorPlan['heights']): (Span & { height: number })[] {
  // The main roof tells where it goes down, also inside a dormer.
  const under = mainUnderside(house)
  if (!under || !heights.length) return []
  const { areas } = areasOf(house, storey)
  return heights.flatMap(({ height, line: [a, b] }) => {
    if (distance(a, b) < SLIVER) return []
    const f = frame(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2)
    const [[u, start], [, end]] = [f.to(a), f.to(b)]
    const rise = under(f.back([u + 0.01, (start + end) / 2])) - under(f.back([u - 0.01, (start + end) / 2]))
    // Along the cheek of a dormer the line runs up the slope.
    if (Math.abs(rise) < SAME) return []
    const low = rise > 0 ? 'left' : 'right'
    return areas.flatMap((area) => {
      const near = sectionsOf(area, f).flatMap(({ v, left, right }): Section[] => {
        const part: [number, number] = [Math.max(v[0], start), Math.min(v[1], end)]
        const cut = (side: Side): Side => [at(side, v, part[0]), at(side, v, part[1])]
        const [l, r] = [cut(left), cut(right)]
        return part[1] > part[0] + SAME && l[0] + l[1] < 2 * u && r[0] + r[1] > 2 * u ? [{ v: part, left: l, right: r }] : []
      })
      return join(near, [low]).flatMap((section) => {
        const { v, [low]: side } = section
        // Lines of different height get their dimensions beside each other.
        const place = v[0] + Math.min(ASIDE * (1 + height), (v[1] - v[0]) * (0.2 + 0.25 * height))
        return (straight(side) ? [place] : v).map((p) => ({ ...span(f.back([at(side, v, p), p]), f.back([u, p])), height }))
      })
    })
  })
}

/** The part of an outline where `inside` is positive; `inside` must be linear. */
function clip(outline: Vec2[], inside: (p: Vec2) => number): Vec2[] {
  return edges(outline).flatMap(([a, b]): Vec2[] => {
    const [p, q] = [inside(a), inside(b)]
    const cut: Vec2[] = p * q < 0 ? [[a[0] + ((b[0] - a[0]) * p) / (p - q), a[1] + ((b[1] - a[1]) * p) / (p - q)]] : []
    return p >= 0 ? [a, ...cut] : cut
  })
}

/** Finds the free space in front of each side of furniture, to the nearest wall or other furniture at the same height. */
export function furnitureGaps(house: House, storey: Storey): (id: string) => Gaps {
  /** With a circle around it. */
  const round = (outline: Vec2[]) => {
    const { minX, maxX, minY, maxY } = bounds(outline)
    const center: Vec2 = [(minX + maxX) / 2, (minY + maxY) / 2]
    return { outline, center, reach: Math.max(...outline.map((p) => distance(p, center))) + SAME }
  }
  const walls = wallOutlines(house, storey).map((w) => round(w.outline))
  const others = storey.moebel.map((f) => ({ f, ...round(furnitureOutline(f)) }))
  const meets = (a: Furniture, b: Furniture) => a.unterkante < b.unterkante + b.hoehe - SAME && b.unterkante < a.unterkante + a.hoehe - SAME
  return (id) => {
    const f = storey.moebel.find((m) => m.id === id)
    if (!f) return { front: null, right: null, back: null, left: null }
    const obstacles = [...walls, ...others.filter((o) => o.f !== f && meets(o.f, f))]
    /** `turn` in quarters: the side then faces +v; it is `width` long and `depth` away from the middle. */
    const gap = (turn: number, width: number, depth: number): Span | null => {
      const { to, back } = frame((f.drehung * Math.PI) / 180 + (turn * Math.PI) / 2)
      const [u0, v0] = to(f.ort)
      const half = Math.max(width / 2 - 0.001, width / 4)
      let nearest: Vec2 | null = null
      for (const { outline: obstacle, center, reach } of obstacles) {
        // Most lie elsewhere; looking closely at them all would take seconds in a full storey.
        const [x, y] = to(center)
        if (Math.abs(x - u0) > half + reach || y + reach < v0 + depth || (nearest && y - reach > v0 + depth + nearest[1])) continue
        const local = obstacle.map((p): Vec2 => ((q) => [q[0] - u0, q[1] - v0 - depth])(to(p)))
        const beside = clip(clip(local, (p) => p[0] + half), (p) => half - p[0])
        // Behind this side, or only touching it from there.
        if (!beside.some((p) => p[1] > SAME)) continue
        const v = Math.max(0, Math.min(...beside.map((p) => p[1])))
        if (nearest && nearest[1] <= v) continue
        const ahead = v > 0 ? beside.filter((p) => p[1] < v + SAME).map((p) => p[0]) : [0]
        nearest = [Math.min(Math.max(0, Math.min(...ahead)), Math.max(...ahead)), v]
      }
      return nearest && span(back([nearest[0] + u0, v0 + depth]), back([nearest[0] + u0, v0 + depth + nearest[1]]))
    }
    const { breite, tiefe } = f
    return { front: gap(2, breite, tiefe / 2), right: gap(-1, tiefe, breite / 2), back: gap(0, breite, tiefe / 2), left: gap(1, tiefe, breite / 2) }
  }
}
