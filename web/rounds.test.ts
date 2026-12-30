import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { skyLight } from '../kern/sky.ts'
import { chartsOf } from './charts.ts'
import { answer, calculate, outsideOf, type Job, type Light } from './rounds.ts'
import { Bake, finish } from './bake.ts'

const position = { altitude: 40, azimuth: 180 }
const light: Light = { kind: 'sonnig', position, ground: 0.2, pits: [] }
/** A corner of floor and wall. */
const charts = () => {
  const group = new THREE.Group()
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff })
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 2), material)
  const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), material)
  wall.position.set(0, 1, 0)
  group.add(floor, wall).updateMatrixWorld(true)
  return chartsOf(group, 0.5)
}
const runner = (bake: Bake, log: Job[] = []) => async (job: Job) => {
  log.push(job)
  return answer(bake, job)
}

describe('calculation in parts', () => {
  it('gives the same light however many parts there are', async () => {
    const c = charts()
    const maps = await Promise.all([1, 7].map(async (parts) => {
      let last: Float32Array | null = null
      await calculate(c, light, runner(new Bake(c, outsideOf(light))), { parts, rounds: [8, 16], onRound: (map) => (last = map.diffuse), stopped: () => false })
      return last!
    }))
    expect(maps[0]!.some((v) => v > 1)).toBe(true)
    expect(maps[1]).toEqual(maps[0])
  })
  it('passes on the light of the sun and leaves out points inside solids, round by round', async () => {
    const c = charts()
    const outside = outsideOf(light)
    const bake = new Bake(c, outside)
    const [sun, solid] = [bake.sun(0, c.texels), bake.solid(0, c.texels)]
    expect(solid.some((s) => s === 1)).toBe(true)
    let expected = finish(c, new Float32Array(c.texels * 3), sun, outside, solid)
    for (const [round, rays] of [8, 16].entries()) expected = finish(c, bake.gather(expected.source, solid, 0, c.texels, rays, round), sun, outside, solid)
    let last: Float32Array | null = null
    await calculate(c, light, runner(bake), { parts: 3, rounds: [8, 16], onRound: (map) => (last = map.diffuse), stopped: () => false })
    expect(last).toEqual(expected.diffuse)
  })
  it('covers every point once in each round, and tells after each round how far it is', async () => {
    const c = charts()
    const jobs: Job[] = []
    const seen: number[] = []
    await calculate(c, light, runner(new Bake(c, outsideOf(light)), jobs), { parts: 5, rounds: [4, 8, 16], onRound: (_, share) => seen.push(share), stopped: () => false })
    // Rays so far among all.
    expect(seen).toEqual([4 / 28, 12 / 28, 1])
    for (const round of [0, 1, 2]) {
      const ranges = jobs.flatMap((j) => (j.kind === 'gather' && j.round === round ? [[j.from, j.to]] : [])).sort((a, b) => a[0]! - b[0]!)
      expect(ranges[0]![0]).toBe(0)
      expect(ranges.at(-1)![1]).toBe(c.texels)
      ranges.slice(1).forEach(([from], i) => expect(from).toBe(ranges[i]![1]))
    }
  })
  it('stops after a change without showing anything any more', async () => {
    const c = charts()
    let rounds = 0
    const jobs: Job[] = []
    await calculate(c, light, runner(new Bake(c, outsideOf(light)), jobs), { parts: 2, rounds: [4, 4, 4], onRound: () => rounds++, stopped: () => rounds === 1 })
    expect(rounds).toBe(1)
    expect(jobs.filter((j) => j.kind === 'gather')).toHaveLength(2)
  })
  it('does something else after the first light is there, before the next round', async () => {
    const c = charts()
    const order: string[] = []
    const run = runner(new Bake(c, outsideOf(light)))
    await calculate(c, light, (job) => { if (job.kind === 'gather') order.push(`round ${job.round}`); return run(job) }, {
      parts: 1, rounds: [4, 4], onRound: () => order.push('shown'), stopped: () => false, afterFirst: async () => void order.push('between'),
    })
    expect(order).toEqual(['round 0', 'shown', 'between', 'round 1', 'shown'])
  })
  it('shows nothing more when it is stopped during that', async () => {
    const c = charts()
    const jobs: Job[] = []
    let [shown, over] = [0, false]
    await calculate(c, light, runner(new Bake(c, outsideOf(light)), jobs), {
      parts: 1, rounds: [4, 4], onRound: () => shown++, stopped: () => over, afterFirst: async () => void (over = true),
    })
    expect(shown).toBe(1)
    expect(jobs.filter((j) => j.kind === 'gather')).toHaveLength(1)
  })
  it('passes on a failure', async () => {
    const c = charts()
    await expect(calculate(c, light, async () => { throw new Error('kaputt') }, { parts: 2, rounds: [4], onRound: () => {}, stopped: () => false })).rejects.toThrow('kaputt')
  })
})

describe('light outside', () => {
  const brightness = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  it('has colours that change neither the amount of sun nor of sky', () => {
    for (const kind of ['sonnig', 'bewoelkt'] as const) {
      const outside = outsideOf({ ...light, kind })
      expect(brightness(outside.skyColour)).toBeCloseTo(1, 6)
      expect(brightness(outside.sunColour)).toBeCloseTo(1, 6)
      expect(outside.sky.horizontal).toBe(skyLight(kind, position).horizontal)
    }
  })
  it('is the reference sky without a position', () => {
    expect(outsideOf({ ...light, position: null }).sky).toMatchObject({ sun: null, horizontal: 10 })
  })
})
