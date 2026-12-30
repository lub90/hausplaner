import { along, distance, type Vec2, type Vec3 } from './plane.ts'
import type { Plot, Surroundings } from './schema.ts'
import { texts } from './texts.ts'

/** What does not fit the neighbours of the plot. */
export function misfits(surroundings: Surroundings, plot: Plot): string[] {
  return surroundings.gebaeude.flatMap(({ name, seiten, dach }) => {
    const building = plot.nachbargebaeude.find((b) => b.name === name)
    if (!building) return [texts.unknownNeighbour(name)]
    const edges = [...seiten.map((side) => side.kante), ...(dach ? [dach.first_kante] : [])]
    const errors = edges.filter((edge) => edge > building.grundriss.length).map((edge) => texts.unknownEdge(name, edge))
    if (dach?.traufe !== undefined && building.hoehe_m !== null && dach.traufe >= building.hoehe_m) errors.push(texts.eavesTooHigh(name))
    return errors
  })
}

export interface GableWall {
  length: number
  /** Upper edge as [distance along the wall, height]. */
  top: Vec2[]
}

/**
 * Gable roof over any outline, with the ridge parallel to one edge and in the middle of the outline.
 * Walls come in the order of the edges.
 */
export function gable(outline: Vec2[], ridgeEdge: number, eaves: number, ridge: number, overhang: number) {
  const next = (i: number) => outline[(i + 1) % outline.length]!
  const [from, to] = [outline[ridgeEdge]!, next(ridgeEdge)]
  const length = distance(from, to)
  const u: Vec2 = [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
  const longways = ([x, y]: Vec2) => x * u[0] + y * u[1]
  const across = ([x, y]: Vec2) => y * u[0] - x * u[1]
  const [ls, cs] = [outline.map(longways), outline.map(across)]
  const [low, high] = [Math.min(...cs), Math.max(...cs)]
  const centre = (low + high) / 2
  const half = (high - low) / 2
  const height = (c: number) => ridge - ((ridge - eaves) * Math.abs(c - centre)) / half

  const walls = outline.map((a, i): GableWall => {
    const b = next(i)
    const size = distance(a, b)
    const [ca, cb] = [across(a) - centre, across(b) - centre]
    const top: Vec2[] = [[0, height(across(a))]]
    if (ca * cb < 0) top.push([(size * ca) / (ca - cb), ridge])
    top.push([size, height(across(b))])
    return { length: size, top }
  })

  const place = (l: number, c: number): Vec3 => [l * u[0] - c * u[1], l * u[1] + c * u[0], height(c)]
  const [start, end] = [Math.min(...ls) - overhang, Math.max(...ls) + overhang]
  // Corners run eaves, eaves, ridge, ridge, counterclockwise from above.
  const roof: Vec3[][] = [
    [place(start, low - overhang), place(end, low - overhang), place(end, centre), place(start, centre)],
    [place(end, high + overhang), place(start, high + overhang), place(start, centre), place(end, centre)],
  ]
  return { walls, roof }
}

/** Points on a line at most `step` apart, always including its corners, with the way from the start. */
export function runAlong(line: Vec2[], step: number): { at: Vec2; s: number }[] {
  const run = [{ at: line[0]!, s: 0 }]
  line.slice(1).forEach((b, i) => {
    const a = line[i]!
    const size = distance(a, b)
    if (size === 0) return
    const parts = Math.ceil(size / step)
    const before = run.at(-1)!.s
    for (let k = 1; k <= parts; k++) run.push({ at: k === parts ? b : along(a, b, k / parts), s: before + (size * k) / parts })
  })
  return run
}
