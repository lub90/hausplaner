import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Bake } from './bake.ts'
import { chartsOf, type Soil } from './charts.ts'
import { cornerCharts, cornerPicture, Corners } from './corners.ts'
import { answer, outsideOf, type Job } from './rounds.ts'

const material = new THREE.MeshStandardMaterial()
const glass = new THREE.MeshStandardMaterial({ transparent: true })
function box([x0, y0, z0]: number[], [x1, y1, z1]: number[], mat = material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1! - x0!, y1! - y0!, z1! - z0!), mat)
  mesh.position.set((x0! + x1!) / 2, (y0! + y1!) / 2, (z0! + z1!) / 2)
  return mesh
}
const group = (...meshes: THREE.Mesh[]) => {
  const g = new THREE.Group().add(...meshes)
  g.updateMatrixWorld(true)
  return g
}
const outside = outsideOf({ kind: 'bewoelkt', position: null, ground: 0.2, pits: [] })
const bakeOf = (g: THREE.Group, soil?: Soil) => new Bake(chartsOf(g, 0.5, soil), outside)
/** Free share at places on the floor, y = 0, looking up. */
const floor = (bake: Bake, places: [number, number][], rays = 4096) =>
  bake.free(Float32Array.from(places.flatMap(([x, z]) => [x, 0.002, z])), Float32Array.from(places.flatMap(() => [0, 1, 0])), rays)
const plate = box([-20, -1, -20], [20, 0, 20])

/** The same beside an endless wall d away, added up over the hemisphere: a ray meets the wall after d / (sin a · cos b). */
function besideWall(d: number) {
  const n = 1000
  let sum = 0
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n)
    for (let k = 0; k < n; k++) {
      const towards = r * Math.cos(((k + 0.5) / n) * 2 * Math.PI)
      sum += towards > 0 ? Math.min(1, d / towards) : 1
    }
  }
  return sum / n ** 2
}

describe('how free a point is', () => {
  it('is all of it on an open floor', () => expect([...floor(bakeOf(group(plate)), [[0, 0], [5, 5]])]).toEqual([1, 1]))
  it('follows from the distance of a wall', () => {
    const bake = bakeOf(group(plate, box([-20, 0, -1], [20, 20, 0])))
    const places = [0.05, 0.3, 0.7]
    floor(bake, places.map((d) => [0, d])).forEach((value, i) => expect(value).toBeCloseTo(besideWall(places[i]!), 2))
    // Half of the hemisphere is taken right at the wall.
    expect(floor(bake, [[0, 0.001]])[0]).toBeCloseTo(0.5, 1)
    const rising = floor(bake, Array.from({ length: 12 }, (_, i) => [0, 0.01 + i * 0.09]))
    rising.slice(1, 11).forEach((value, i) => expect(value).toBeGreaterThan(rising[i]!))
    expect([...floor(bake, [[0, 1.001], [0, 3]])]).toEqual([1, 1])
  })
  it('does not change beside glass or ground', () => {
    expect(floor(bakeOf(group(plate, box([-20, 0, -0.02], [20, 20, 0], glass))), [[0, 0.3]])[0]).toBe(1)
    const soil: Soil = { minX: -20, minY: -20, step: 1, columns: 41, rows: 41, height: ([, y]) => (y > 0 ? 5 : -2), albedo: [0, 0, 0] }
    expect(floor(bakeOf(group(plate), soil), [[0, 0.3]])[0]).toBe(1)
  })
  it('sees a wall behind glass', () => {
    const bake = bakeOf(group(plate, box([-20, 0, 0.1], [20, 20, 0.12], glass), box([-20, 0, -1], [20, 20, 0])))
    expect(floor(bake, [[0, 0.3]])[0]).toBeCloseTo(besideWall(0.3), 2)
  })
  it('is unknown inside a solid', () => {
    expect([...floor(bakeOf(group(plate, box([0, 0, 0], [2, 0.5, 1]))), [[1, 0.5], [0.05, 0.05]], 64)]).toEqual([-1, -1])
  })
})

const all = async (corners: Corners, bake: Bake) => corners.finish(async (job) => answer(bake, job), 2, () => false)

describe('picture of the shadows', () => {
  it('has neither black nor bright seams where something stands on the floor', async () => {
    const g = group(box([0, -0.2, 0], [4, 0, 4]), box([1, 0, 1], [2, 1, 2]))
    const corners = new Corners(cornerCharts(g, 0.1))
    await all(corners, bakeOf(g))
    const { charts, width } = corners.charts
    const data = corners.picture()
    const top = charts.find((c) => c.normal[1] > 0.9 && c.width > 3)!
    /** From the edge of the floor at x = 0 to the box, along its middle. */
    const alongX = Math.abs(top.u[0]) > 0.9
    const at = (x: number) => {
      const [a, b] = alongX ? [x, 1.5] : [1.5, x]
      const place = (axis: readonly number[], first: number, second: number, size: number, n: number) => Math.round(((axis[0]! * (first - top.origin[0]) + axis[2]! * (second - top.origin[2])) / size) * (n - 1))
      const [p, q] = alongX ? [a, b] : [b, a]
      return data[(top.y + place(top.v, p, q, top.height, top.rows)) * width + top.x + place(top.u, p, q, top.width, top.columns)]!
    }
    expect(at(0)).toBe(255)
    expect(at(0.5)).toBeGreaterThan(at(0.9))
    // Under the box the light of the floor would seep out if it stayed white, and a black rim would show if it were 0.
    expect(at(1)).toBeGreaterThan(80)
    expect(at(1)).toBeLessThan(at(0.5))
    expect(at(1.1)).toBeLessThan(200)
    expect(at(1.1)).toBeGreaterThan(80)
  })
  it('is white for everything without shadows of its own', () => {
    const charts = cornerCharts(group())
    const data = cornerPicture(charts, new Float32Array(0))
    for (const y of [-1, 0, 1, 2]) for (const x of [-1, 0, 1, 2]) expect(data[(charts.openAt.y + y) * charts.width + charts.openAt.x + x]).toBe(255)
  })
})

describe('calculation in chunks', () => {
  const g = group(box([0, -0.2, 0], [8, 0, 8]), box([1, 0, 1], [2, 1, 2]))
  const bake = bakeOf(g)
  const fresh = () => new Corners(cornerCharts(g))
  it('goes on where it was stopped, and never starts again once done', async () => {
    const corners = fresh()
    const jobs: Job[] = []
    const run = async (job: Job) => {
      jobs.push(job)
      return job.kind === 'corners' ? new Float32Array(job.points.length / 3).fill(0.5) : new Uint8Array()
    }
    expect(await corners.finish(run, 1, () => jobs.length === 2)).toBe(false)
    expect(jobs).toHaveLength(2)
    expect(await corners.finish(run, 3, () => false)).toBe(true)
    const covered = corners.charts.covered.reduce((a, b) => a + b, 0)
    expect(jobs.reduce((sum, j) => sum + (j.kind === 'corners' ? j.points.length / 3 : 0), 0)).toBe(covered)
    const before = jobs.length
    expect(await corners.finish(run, 3, () => false)).toBe(true)
    expect(jobs).toHaveLength(before)
  })
  it('keeps the rest open after a failure', async () => {
    const corners = fresh()
    await expect(corners.finish(async () => { throw new Error('kaputt') }, 2, () => false)).rejects.toThrow('kaputt')
    expect(corners.done).toBe(false)
    expect(await all(corners, bake)).toBe(true)
  })
})
