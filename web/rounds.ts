import type { Vec3 } from '../kern/plane.ts'
import { skyLight, type SkyKind } from '../kern/sky.ts'
import type { SunPosition } from '../kern/sun.ts'
import { finish, type Bake, type LightMap, type Outside } from './bake.ts'
import type { Charts } from './charts.ts'
import type { Glow } from './glow.ts'

// Splits the light calculation into parts for several workers, and into rounds that get more and more exact.

/** Only plain data, so that it can be sent to a worker. */
export interface Light {
  kind: SkyKind
  /** Null: the place is unknown. */
  position: SunPosition | null
  ground: number
  pits: Outside['pits']
  lamps?: Glow[]
}

export type Job =
  | { kind: 'sun' | 'solid' | 'lamps'; from: number; to: number }
  | { kind: 'gather'; from: number; to: number; rays: number; round: number; source: Float32Array; solid: Uint8Array }
  | { kind: 'corners'; points: Float32Array; normals: Float32Array; rays: number }

/** Every round adds one more bounce. The first is there quickly. */
export const ROUNDS = [16, 32, 64, 128, 256]

const even = (colour: Vec3): Vec3 => {
  const brightness = 0.2126 * colour[0] + 0.7152 * colour[1] + 0.0722 * colour[2]
  return colour.map((v) => v / brightness) as Vec3
}
const COLOURS: Record<SkyKind, Vec3> = { sonnig: even([0.75, 1, 1.6]), bewoelkt: even([0.96, 1, 1.06]) }
const SUN = even([1.15, 0.98, 0.8])

export const outsideOf = ({ kind, position, ground, pits }: Light): Outside => {
  const sky = skyLight(kind, position)
  return { sky, skyColour: COLOURS[sky.kind], sunColour: SUN, ground, pits }
}

export function answer(bake: Bake, job: Job): Float32Array | Uint8Array {
  if (job.kind === 'gather') return bake.gather(job.source, job.solid, job.from, job.to, job.rays, job.round)
  if (job.kind === 'corners') return bake.free(job.points, job.normals, job.rays)
  if (job.kind === 'lamps') return bake.lamps(job.from, job.to)
  return job.kind === 'sun' ? bake.sun(job.from, job.to) : bake.solid(job.from, job.to)
}

export interface Options {
  /** Several for each worker, because some points take longer than others. */
  parts: number
  rounds: number[]
  onRound(map: LightMap, share: number): void
  stopped(): boolean
  /** Work that waits until the first round shows, and holds back the others. */
  afterFirst?(): Promise<void>
}

export async function calculate(charts: Charts, light: Light, run: (job: Job) => Promise<Float32Array | Uint8Array>, { parts, rounds, onRound, stopped, afterFirst }: Options) {
  const { texels } = charts
  const ranges = Array.from({ length: parts }, (_, i) => ({ from: Math.floor((texels * i) / parts), to: Math.floor((texels * (i + 1)) / parts) })).filter((r) => r.to > r.from)
  const all = async <T extends Float32Array | Uint8Array>(result: T, job: (range: { from: number; to: number }) => Job, each: number) => {
    await Promise.all(ranges.map(async (range) => result.set(await run(job(range)), range.from * each)))
    return result
  }
  const [sun, solid, lamps] = await Promise.all([
    all(new Float32Array(texels), (r) => ({ kind: 'sun', ...r }), 1),
    all(new Uint8Array(texels), (r) => ({ kind: 'solid', ...r }), 1),
    light.lamps?.length ? all(new Float32Array(texels * 3), (r) => ({ kind: 'lamps', ...r }), 3) : null,
  ])
  const outside = outsideOf(light)
  let map = finish(charts, lamps ?? new Float32Array(texels * 3), sun, outside, solid)
  const total = rounds.reduce((a, b) => a + b, 0)
  let done = 0
  for (const [round, rays] of rounds.entries()) {
    if (stopped()) return
    const { source } = map
    const found = await all(new Float32Array(texels * 3), (r) => ({ kind: 'gather', ...r, rays, round, source, solid }), 3)
    if (stopped()) return
    lamps?.forEach((v, i) => (found[i]! += v))
    map = finish(charts, found, sun, outside, solid)
    onRound(map, (done += rays) / total)
    if (round === 0) await afterFirst?.()
  }
}
