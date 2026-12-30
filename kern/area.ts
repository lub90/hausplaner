import { areaPathsD, differenceD, FillRule, intersectD, unionD, type PathD, type PathsD } from 'clipper2-ts'
import { signedArea, type Vec2 } from './plane.ts'

// Areas of outlines that may touch, overlap or turn either way.

/** Decimals kept while clipping: a tenth of a micrometre. */
const PRECISION = 7

/** All the same way round, so that overlaps never cancel out. */
const path = (outline: Vec2[]): PathD => (signedArea(outline) < 0 ? outline.toReversed() : outline).map(([x, y]) => ({ x, y }))
const paths = (outlines: Vec2[][]): PathsD => outlines.map(path)
const joined = (outlines: Vec2[][]): PathsD => unionD(paths(outlines), FillRule.NonZero, PRECISION)

/** Area covered by at least one of the outlines. */
export const unionArea = (outlines: Vec2[][]): number => (outlines.length ? areaPathsD(joined(outlines)) : 0)

/** Area of the outlines that lies outside the zone. */
export const areaOutside = (outlines: Vec2[][], zone: Vec2[]): number =>
  areaPathsD(differenceD(joined(outlines), joined([zone]), FillRule.NonZero, PRECISION))

/** Area of the outlines that lies inside the zone. */
export const areaInside = (outlines: Vec2[][], zone: Vec2[]): number =>
  outlines.length === 0 ? 0 : areaPathsD(intersectD(joined(outlines), joined([zone]), FillRule.NonZero, PRECISION))

/** Area covered by the outlines without the parts that `cuts` cover, only counting what lies in `within`. */
export function areaWithout(outlines: Vec2[][], cuts: Vec2[][], within?: Vec2[]): number {
  const rest = differenceD(joined(outlines), joined(cuts), FillRule.NonZero, PRECISION)
  return areaPathsD(within ? intersectD(rest, joined([within]), FillRule.NonZero, PRECISION) : rest)
}

/** The parts of the outlines that lie inside the zone. */
export const intersection = (outlines: Vec2[][], zone: Vec2[]): Vec2[][] =>
  intersectD(joined(outlines), joined([zone]), FillRule.NonZero, PRECISION).map((ring) => ring.map(({ x, y }): Vec2 => [x, y]))

/** What is left of the outlines without the cuts: outer rings counterclockwise, holes clockwise. */
export const difference = (outlines: Vec2[][], cuts: Vec2[][]): Vec2[][] =>
  differenceD(joined(outlines), joined(cuts), FillRule.NonZero, PRECISION).map((ring) => ring.map(({ x, y }): Vec2 => [x, y]))
