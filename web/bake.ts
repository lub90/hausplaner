import * as THREE from 'three'
import { MeshBVH, SAH } from 'three-mesh-bvh'
import { contains, type Vec2, type Vec3 } from '../kern/plane.ts'
import type { Sky } from '../kern/sky.ts'
import { GLASS, OPEN, type Charts } from './charts.ts'

// Daylight on every measuring point, in klx. Light starts only in the sky and the sun; surfaces pass it on.

/** Share of light that a window lets through, straight and scattered alike. */
export const PANE = 0.8
/** Points of which more rays than this hit the back of a surface lie inside a solid. */
const INSIDE = 0.25
/** The same for the ground; more, because a cellar window may look into it. */
const BURIED = 0.75
const STEP = 1e-4
const PASSES = 16

export interface Outside {
  sky: Sky
  /** Colours with a brightness of 1. */
  skyColour: Vec3
  sunColour: Vec3
  /** Share of light reflected by the ground beyond the model. */
  ground: number
  /** Places without ground, in model coordinates (y north, z up). */
  pits: { outline: Vec2[]; below: number }[]
}

/** Light on an upright surface in the open, without direct sun: half the sky and half the lit ground. */
export const openLight = ({ sky, skyColour, sunColour, ground }: Outside): Vec3 => {
  const sun = sky.sun ? sky.sun.illuminance * Math.max(0, sky.sun.direction[2]) : 0
  return skyColour.map((c, i) => (sky.horizontal * c + ground * (sky.horizontal * c + sun * sunColour[i]!)) / 2) as Vec3
}

export interface LightMap {
  /** From sky and surfaces; the picture adds the direct sun. */
  diffuse: Float32Array
  /** With the direct sun: what surfaces pass on in the next round. */
  source: Float32Array
}

/** Two numbers from 0 to 1 that differ from point to point but not from run to run. */
function start(seed: number): [number, number] {
  let h = Math.imul(seed + 1, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  const second = Math.imul(h ^ 0x5bd1e995, 0xc2b2ae35)
  return [(h >>> 0) / 2 ** 32, ((second ^ (second >>> 16)) >>> 0) / 2 ** 32]
}

export class Bake {
  readonly #charts: Charts
  readonly #outside: Outside
  readonly #bvh: MeshBVH | null
  readonly #ray = new THREE.Ray()
  readonly #n = new THREE.Vector3()
  readonly #side = new THREE.Vector3()
  readonly #up = new THREE.Vector3()
  readonly #beyond: Vec3
  readonly #open: Vec3
  /** Of the last ray: the light it brings, and whether it hit a back. */
  readonly #found: Vec3 = [0, 0, 0]
  #back: 'solid' | 'ground' | null = null

  constructor(charts: Charts, outside: Outside) {
    this.#charts = charts
    this.#outside = outside
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(charts.triangles, 3))
    this.#bvh = charts.owner.length ? new MeshBVH(geometry, { indirect: true, strategy: SAH }) : null
    const { sky, skyColour, sunColour, ground } = outside
    this.#open = openLight(outside)
    const sun = sky.sun ? sky.sun.illuminance * Math.max(0, sky.sun.direction[2]) : 0
    this.#beyond = skyColour.map((c, i) => (ground / Math.PI) * (sky.horizontal * c + sun * sunColour[i]!)) as Vec3
  }

  /** The first surface on the way that is neither glass nor dug-out ground; `through` is the light left by the glass. */
  #hit(): { point: THREE.Vector3; face: number; back: boolean; through: number } | { through: number; point: null } {
    let through = 1
    for (let i = 0; i < PASSES && this.#bvh; i++) {
      const hit = this.#bvh.raycastFirst(this.#ray, THREE.DoubleSide)
      if (!hit) return { point: null, through }
      const face = hit.faceIndex!
      const owner = this.#charts.owner[face]!
      const { x, y, z } = hit.point
      // A pane has two faces and counts once, where the light goes in.
      if (owner === GLASS) through *= hit.face!.normal.dot(this.#ray.direction) < 0 ? PANE : 1
      else if (!this.#dugOut(owner, x, -z, y)) return { point: hit.point, face, back: hit.face!.normal.dot(this.#ray.direction) > 0, through }
      this.#ray.origin.copy(hit.point).addScaledVector(this.#ray.direction, STEP)
    }
    return { point: null, through: this.#bvh ? 0 : 1 }
  }

  #isGround = (owner: number) => this.#charts.soil && owner === this.#charts.charts.length - 1

  #dugOut(owner: number, x: number, y: number, height: number) {
    return this.#isGround(owner) && this.#outside.pits.some((p) => height > p.below && contains(p.outline, [x, y]))
  }

  #trace(source: Float32Array) {
    const found = this.#found
    this.#back = null
    const hit = this.#hit()
    const { x, y, z } = this.#ray.direction
    if (!hit.point) {
      const { sky, skyColour } = this.#outside
      const light = y > 0 ? sky.luminance([x, -z, y]) : 0
      for (let i = 0; i < 3; i++) found[i] = hit.through * (y > 0 ? light * skyColour[i]! : this.#beyond[i]!)
      return
    }
    const owner = this.#charts.owner[hit.face]!
    if (owner <= OPEN) {
      const albedo = this.#charts.open[OPEN - owner]!
      for (let i = 0; i < 3; i++) found[i] = (hit.through * albedo[i]! * this.#open[i]!) / Math.PI
      return
    }
    if (hit.back) {
      this.#back = this.#isGround(owner) ? 'ground' : 'solid'
      found.fill(0)
      return
    }
    const chart = this.#charts.charts[owner]!
    const { origin, u, v, columns, rows, width, height, albedo } = chart
    const [dx, dy, dz] = [hit.point.x - origin[0], hit.point.y - origin[1], hit.point.z - origin[2]]
    const place = (a: Vec3, size: number, count: number) => Math.min(count - 1, Math.max(0, Math.round(((dx * a[0] + dy * a[1] + dz * a[2]) / size) * (count - 1))))
    const at = (chart.first + place(v, height, rows) * columns + place(u, width, columns)) * 3
    for (let i = 0; i < 3; i++) found[i] = (hit.through * albedo[i]! * source[at + i]!) / Math.PI
  }

  /** Light from sky and surfaces on the points `from` to `to`. `round` makes every round use other rays. */
  gather(source: Float32Array, solid: Uint8Array, from: number, to: number, rays: number, round: number): Float32Array {
    const light = new Float32Array((to - from) * 3)
    for (let at = from; at < to; at++) {
      if (solid[at]) continue
      const sum = [0, 0, 0]
      this.#around(at, rays, round, () => {
        this.#trace(source)
        for (let c = 0; c < 3; c++) sum[c]! += this.#found[c]!
      })
      light.set(sum.map((s) => (s * Math.PI) / rays), (at - from) * 3)
    }
    return light
  }

  /** Points from `from` to `to` that lie inside a solid, below the ground or beside their surface: 1. */
  solid(from: number, to: number): Uint8Array {
    const result = new Uint8Array(to - from)
    const none = new Float32Array(this.#charts.texels * 3)
    const rays = 12
    for (let at = from; at < to; at++) {
      const backs = { solid: 0, ground: 0 }
      if (this.#charts.covered[at]) {
        this.#around(at, rays, 0, () => {
          this.#trace(none)
          if (this.#back) backs[this.#back]++
        })
      }
      result[at - from] = !this.#charts.covered[at] || backs.solid > rays * INSIDE || backs.ground > rays * BURIED ? 1 : 0
    }
    return result
  }

  /** Sends rays over the hemisphere of a point, evenly spread, more towards the middle: every ray counts the same. */
  #around(at: number, rays: number, round: number, each: () => void) {
    const { points, normals } = this.#charts
    const [n, side, up] = [this.#n, this.#side, this.#up]
    n.fromArray(normals, at * 3)
    side.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize()
    up.copy(n).cross(side)
    const [s1, s2] = start(at * 31 + round)
    for (let i = 0; i < rays; i++) {
      const r2 = (s1 + (i + 0.5) * 0.7548776662466927) % 1
      const angle = ((s2 + (i + 0.5) * 0.5698402909980532) % 1) * 2 * Math.PI
      const r = Math.sqrt(r2)
      this.#ray.origin.fromArray(points, at * 3)
      this.#ray.direction.copy(n).multiplyScalar(Math.sqrt(1 - r2)).addScaledVector(side, r * Math.cos(angle)).addScaledVector(up, r * Math.sin(angle)).normalize()
      each()
    }
  }

  /** Direct sun on the points `from` to `to`, averaged over the surroundings of each. */
  sun(from: number, to: number): Float32Array {
    const result = new Float32Array(to - from)
    const { sun } = this.#outside.sky
    if (!sun) return result
    const [x, y, z] = sun.direction
    const direction = new THREE.Vector3(x, z, -y)
    const { charts, points, normals, covered } = this.#charts
    const n = this.#n
    for (const chart of charts) {
      const [stepU, stepV] = [chart.width / (chart.columns - 1) / 4, chart.height / (chart.rows - 1) / 4]
      for (let at = Math.max(from, chart.first); at < Math.min(to, chart.first + chart.columns * chart.rows); at++) {
        const cos = n.fromArray(normals, at * 3).dot(direction)
        if (cos <= 0 || !covered[at]) continue
        let sum = 0
        for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const origin = this.#ray.origin.fromArray(points, at * 3)
          for (const [c, axis] of (['x', 'y', 'z'] as const).entries()) origin[axis] += chart.u[c]! * stepU * i + chart.v[c]! * stepV * k
          // The ground is laid out level; on a slope the places around follow the slope.
          this.#side.set(...chart.u).multiplyScalar(stepU * i).addScaledVector(this.#up.set(...chart.v), stepV * k)
          origin.addScaledVector(n, -n.dot(this.#side))
          this.#ray.direction.copy(direction)
          const hit = this.#hit()
          if (!hit.point) sum += hit.through
        }
        result[at - from] = (sum / 4) * cos * sun.illuminance
      }
    }
    return result
  }
}

/** Smooths the noise within each surface and fills points without light of their own from those beside them. */
export function finish(charts: Charts, light: Float32Array, sun: Float32Array, { sunColour }: Outside, solid: Uint8Array): LightMap {
  const diffuse = new Float32Array(light.length)
  const valid = new Uint8Array(charts.texels)
  // The sun is a fourth channel: filled as well, but not smoothed, because its edges are sharp.
  const sunny = sun.slice()
  for (const { first, columns, rows } of charts.charts) {
    for (let at = first; at < first + columns * rows; at++) valid[at] = solid[at] ? 0 : 1
    const around = (at: number, use: Uint8Array, from: Float32Array, to: Float32Array, own: number) => {
      const [column, row] = [(at - first) % columns, Math.floor((at - first) / columns)]
      let weight = 0
      const sum = [0, 0, 0]
      let brightness = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [x, y] = [column + dx, row + dy]
          if (x < 0 || y < 0 || x >= columns || y >= rows) continue
          const other = first + y * columns + x
          if (!use[other]) continue
          const w = dx === 0 && dy === 0 ? own : dx === 0 || dy === 0 ? 2 : 1
          weight += w
          for (let c = 0; c < 3; c++) sum[c]! += w * from[other * 3 + c]!
          brightness += w * sunny[other]!
        }
      }
      if (weight) for (let c = 0; c < 3; c++) to[at * 3 + c] = sum[c]! / weight
      if (own === 0) sunny[at] = weight ? brightness / weight : 0
      return weight > 0
    }
    const all = Array.from({ length: columns * rows }, (_, i) => first + i)
    for (const at of all) if (valid[at]) around(at, valid, light, diffuse, 4)
    let missing = all.filter((at) => !valid[at])
    while (missing.length && missing.length < all.length) {
      const filled = missing.filter((at) => around(at, valid, diffuse, diffuse, 0))
      if (!filled.length) break
      for (const at of filled) valid[at] = 1
      missing = missing.filter((at) => !valid[at])
    }
  }
  const source = diffuse.map((value, i) => value + sunny[Math.floor(i / 3)]! * sunColour[i % 3]!)
  return { diffuse, source }
}
