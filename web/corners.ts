import type * as THREE from 'three'
import { chartsOf, type Charts } from './charts.ts'
import type { Job } from './rounds.ts'

// Soft shadows in corners and under furniture. They depend on the house alone, not on sun and sky.

/** Distance of the measuring points, in metres. */
export const FINE = 0.05
const RAYS = 24
/** Points in one job for a worker. */
const CHUNK = 8192
const FREE = 255

/** The house with finer points. Neighbours and things in the open stay without corner shadows. */
export const cornerCharts = (group: THREE.Object3D, size = FINE): Charts => chartsOf(group, size, undefined, { uv: 'uv2', width: 4096, most: 2_000_000, ownOnly: true })

/** The shadows as a picture, one byte a point. Points inside solids get their value from those beside them. */
export function cornerPicture({ charts, openAt, width, height }: Charts, free: Float32Array): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(width * height).fill(FREE)
  for (const { first, columns, rows, x, y } of charts) {
    let own = free.slice(first, first + columns * rows)
    /** Average around a point of those that are known; -1 without any. */
    const around = (from: Float32Array, column: number, row: number) => {
      let [sum, weight] = [0, 0]
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
        for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c++) {
          const value = from[r * columns + c]!
          if (value < 0) continue
          const w = (r === row ? 2 : 1) * (c === column ? 2 : 1)
          sum += w * value
          weight += w
        }
      }
      return weight ? sum / weight : -1
    }
    const smooth = own.slice()
    for (let i = 0; i < own.length; i++) if (own[i]! >= 0) smooth[i] = around(own, i % columns, Math.floor(i / columns))
    own = smooth
    // A few steps are enough for a rim that no eye sees; the rest lies deep inside something.
    for (let step = 0; step < 4; step++) {
      const next = own.slice()
      for (let i = 0; i < own.length; i++) if (own[i]! < 0) next[i] = around(own, i % columns, Math.floor(i / columns))
      own = next
    }
    for (let row = -1; row <= rows; row++) {
      for (let column = -1; column <= columns; column++) {
        const value = own[Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))]!
        data[(y + row) * width + x + column] = value < 0 ? FREE : Math.round(Math.min(1, value) * FREE)
      }
    }
  }
  for (let row = -1; row < 3; row++) data.fill(FREE, (openAt.y + row) * width + openAt.x - 1, (openAt.y + row) * width + openAt.x + 3)
  return data
}

/** The corner shadows of one built house. What is calculated stays, also when the light changes in between. */
export class Corners {
  readonly charts: Charts
  readonly #free: Float32Array
  /** Numbers of points that lie on their surface. */
  readonly #points: Int32Array
  readonly #open: Set<number>

  constructor(charts: Charts) {
    this.charts = charts
    this.#free = new Float32Array(charts.texels).fill(-1)
    this.#points = Int32Array.from({ length: charts.covered.reduce((sum, c) => sum + c, 0) })
    let count = 0
    charts.covered.forEach((c, i) => c && (this.#points[count++] = i))
    this.#open = new Set(Array.from({ length: Math.ceil(count / CHUNK) }, (_, i) => i))
  }

  get done() {
    return this.#open.size === 0
  }

  /** Calculates what is missing, a few jobs at a time. True once everything is there. */
  async finish(run: (job: Job) => Promise<Float32Array | Uint8Array>, atOnce: number, stopped: () => boolean): Promise<boolean> {
    const waiting = [...this.#open]
    const next = async (): Promise<void> => {
      const chunk = waiting.shift()
      if (chunk === undefined || stopped()) return
      const numbers = this.#points.subarray(chunk * CHUNK, (chunk + 1) * CHUNK)
      const pick = (from: Float32Array) => {
        const result = new Float32Array(numbers.length * 3)
        numbers.forEach((at, i) => { for (let c = 0; c < 3; c++) result[i * 3 + c] = from[at * 3 + c]! })
        return result
      }
      const found = await run({ kind: 'corners', points: pick(this.charts.points), normals: pick(this.charts.normals), rays: RAYS })
      numbers.forEach((at, i) => (this.#free[at] = found[i]!))
      this.#open.delete(chunk)
      return next()
    }
    await Promise.all(Array.from({ length: atOnce }, next))
    return this.done
  }

  picture = () => cornerPicture(this.charts, this.#free)
}
