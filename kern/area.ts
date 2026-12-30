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

/** An outline with holes. */
export interface Piece {
  outline: Vec2[]
  holes: Vec2[][]
}

/** Pieces smaller than this many square metres come from rounding. */
const CRUMB = 1e-6

/** Sorts rings into pieces: every hole goes to the smallest outline around it. */
function pieces(rings: PathsD): Piece[] {
  const all = rings.map((ring) => ring.map(({ x, y }): Vec2 => [x, y])).map((outline) => ({ outline, area: signedArea(outline) }))
  const outer = all.filter((r) => r.area > CRUMB).sort((a, b) => a.area - b.area).map(({ outline }): Piece => ({ outline, holes: [] }))
  for (const { outline } of all.filter((r) => r.area < -CRUMB)) {
    // A hole may touch its outline in a corner, so its middle decides.
    outer.find((p) => areaInside([outline], p.outline) > Math.abs(signedArea(outline)) / 2)?.holes.push(outline)
  }
  return outer.reverse()
}

export interface LayeredPiece extends Piece {
  /** 0: covered by no cut, else the number of the layer. */
  layer: number
}

/** Splits a surface: first what no cut covers, then for each layer of cuts what it covers and no earlier layer does. */
export function splitBy(outline: Vec2[], holes: Vec2[][], ...layers: Vec2[][][]): LayeredPiece[] {
  const whole = differenceD(joined([outline]), joined(holes), FillRule.NonZero, PRECISION)
  const from = (rings: PathsD, layer: number) => pieces(rings).map((piece) => ({ ...piece, layer }))
  const covered = layers.map((cuts, i) => {
    const mine = intersectD(whole, joined(cuts), FillRule.NonZero, PRECISION)
    return from(differenceD(mine, joined(layers.slice(0, i).flat()), FillRule.NonZero, PRECISION), i + 1)
  })
  return [...from(differenceD(whole, joined(layers.flat()), FillRule.NonZero, PRECISION), 0), ...covered.flat()]
}
