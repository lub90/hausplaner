import { houseToWorld } from './house.ts'
import { along, contains, distance, distanceToOutline, type Vec2, type Vec3 } from './plane.ts'
import type { House, Plot, Surroundings } from './schema.ts'
import { texts } from './texts.ts'

/** What does not fit the neighbours of the plot. */
export function misfits(surroundings: Surroundings, plot: Plot): string[] {
  const steps = surroundings.stufen.filter(({ id }) => !plot.gelaende_stufen.some((s) => s.id === id)).map(({ id }) => texts.unknownStep(id))
  const buildings = surroundings.gebaeude.flatMap(({ name, seiten, dach }) => {
    const building = plot.nachbargebaeude.find((b) => b.name === name)
    if (!building) return [texts.unknownNeighbour(name)]
    const edges = [...seiten.map((side) => side.kante), ...(dach ? [dach.first_kante] : [])]
    const errors = edges.filter((edge) => edge > building.grundriss.length).map((edge) => texts.unknownEdge(name, edge))
    if (dach?.form === 'satteldach' && edgeLength(building.grundriss, dach.first_kante - 1) === 0) errors.push(texts.edgeWithoutLength(name, dach.first_kante))
    if (dach?.traufe !== undefined && building.hoehe_m !== null && dach.traufe >= building.hoehe_m) errors.push(texts.eavesTooHigh(name))
    return errors
  })
  return [...buildings, ...steps]
}

/** Whether a corner of the model lies more than a metre outside the footprint. */
export function misplaced(model: House, footprint: Vec2[]): boolean {
  return model.geschosse.some(({ umriss }) =>
    umriss.some((corner) => {
      const p = houseToWorld(model.lage, corner)
      return !contains(footprint, p) && distanceToOutline(footprint, p) > 1
    }),
  )
}

/** Materials of a house whose texture the surroundings do not have. */
export const missingTextures = (house: House, surroundings: Surroundings | null): string[] =>
  house.materialien.flatMap(({ id, textur }) => (textur === undefined || surroundings?.texturen.some((t) => t.id === textur) ? [] : [texts.missingTexture(id, textur)]))

/** Null when the outline has no such edge. */
function edgeLength(outline: Vec2[], index: number): number | null {
  const from = outline[index]
  return from ? distance(from, outline[(index + 1) % outline.length]!) : null
}

export interface GableWall {
  length: number
  /** Upper edge as [distance along the wall, height]. */
  top: Vec2[]
}

/**
 * Gable roof over any outline, with the ridge parallel to one edge and in the middle of the outline.
 * Walls come in the order of the edges. Null when no such roof is possible.
 */
export function gable(outline: Vec2[], ridgeEdge: number, eaves: number, ridge: number, overhang: number) {
  const length = edgeLength(outline, ridgeEdge)
  if (!length || eaves >= ridge) return null
  const next = (i: number) => outline[(i + 1) % outline.length]!
  const [from, to] = [outline[ridgeEdge]!, next(ridgeEdge)]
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

/** Four corners, with their place in the image in metres. */
export interface Quad {
  corners: Vec3[]
  uv: Vec2[]
}

/** Faces of a fence or simple wall that follows the ground. The image runs on around corners. */
export function fenceParts(fence: Pick<Surroundings['zaeune'][number], 'verlauf' | 'hoehe' | 'staerke'>, terrain: (p: Vec2) => number): Quad[] {
  const parts: Quad[] = []
  let way = 0
  fence.verlauf.slice(1).forEach((b, i) => {
    const a = fence.verlauf[i]!
    const length = distance(a, b)
    if (length === 0) return
    const side: Vec2 = [((a[1] - b[1]) / length) * (fence.staerke / 2), ((b[0] - a[0]) / length) * (fence.staerke / 2)]
    // Long fences get longer pieces.
    const run = runAlong([a, b], Math.max(0.5, length / 200))
    const place = ({ at }: (typeof run)[number], across: number, up: number): Vec3 => [
      at[0] + side[0] * across, at[1] + side[1] * across, terrain(at) + up,
    ]
    run.slice(1).forEach((to, k) => {
      const from = run[k]!
      const [s, t] = [way + from.s, way + to.s]
      for (const across of fence.staerke === 0 ? [0] : [1, -1]) {
        parts.push({
          corners: [place(from, across, 0), place(to, across, 0), place(to, across, fence.hoehe), place(from, across, fence.hoehe)],
          uv: [[s, 0], [t, 0], [t, fence.hoehe], [s, fence.hoehe]],
        })
      }
      if (fence.staerke === 0) return
      parts.push({
        corners: [place(from, -1, fence.hoehe), place(to, -1, fence.hoehe), place(to, 1, fence.hoehe), place(from, 1, fence.hoehe)],
        uv: [[s, 0], [t, 0], [t, fence.staerke], [s, fence.staerke]],
      })
    })
    if (fence.staerke > 0) {
      for (const end of [run[0]!, run.at(-1)!]) {
        parts.push({
          corners: [place(end, -1, 0), place(end, 1, 0), place(end, 1, fence.hoehe), place(end, -1, fence.hoehe)],
          uv: [[0, 0], [fence.staerke, 0], [fence.staerke, fence.hoehe], [0, fence.hoehe]],
        })
      }
    }
    way += length
  })
  return parts
}
