import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import type { ToWorker } from './bakeworker.ts'
import { cornerCharts } from './corners.ts'
import { Daylight, type Progress } from './daylight.ts'
import { Looks, TextureStore } from './looks.ts'
import type { Job } from './rounds.ts'
import { buildScene } from './scene.ts'

/** What the workers were asked, and how they answer corner jobs. */
let jobs: Job[] = []
let mode: 'ok' | 'fail' | 'silent' = 'ok'
/** Corner jobs still answered before the workers fall silent. */
let answers = Infinity
/** How many corner jobs were answered. */
let delivered = 0
let workers: FakeWorker[] = []
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  ended = false
  constructor() {
    workers.push(this)
  }
  postMessage(message: ToWorker) {
    if (!('job' in message)) return
    const { id, job } = message
    jobs.push(job)
    if (job.kind === 'corners' && (mode === 'silent' || answers-- <= 0)) return
    const size = job.kind === 'corners' ? job.points.length / 3 : (job.to - job.from) * (job.kind === 'gather' ? 3 : 1)
    const data = job.kind === 'corners' && mode === 'fail' ? { id, error: 'kaputt' } : { id, result: job.kind === 'solid' ? new Uint8Array(size) : new Float32Array(size).fill(0.5) }
    setTimeout(() => {
      if (this.ended) return
      this.onmessage?.({ data })
      if (job.kind === 'corners') delivered++
    })
  }
  terminate = () => (this.ended = true)
}
beforeEach(() => {
  jobs = []
  mode = 'ok'
  answers = Infinity
  delivered = 0
  workers = []
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  vi.stubGlobal('Worker', FakeWorker)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  // A failed test would otherwise go on calculating into the next one.
  for (const w of workers) w.terminate()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const plot = parsePlot(JSON.stringify(testPlot()))
const house = parseHouse(JSON.stringify(testHouse()))
if (!plot.ok || !house.ok) throw new Error('test data')
const world = createWorld(plot.value, house.value)
const built = () => buildScene(world, null, {}, new Looks(null, {}, new TextureStore()))
const noon = { altitude: 40, azimuth: 180 }

function start() {
  const seen: Progress[] = []
  const day = new Daylight({ toneMappingExposure: 1, render() {} } as unknown as THREE.WebGLRenderer, new THREE.Scene(), (p) => seen.push(p))
  const done = (count = 1) => vi.waitFor(() => expect(seen.filter((p) => p.kind === 'done')).toHaveLength(count), 20_000)
  return { day, seen, done }
}
const corners = () => jobs.filter((j) => j.kind === 'corners').length
const maps = (group: THREE.Object3D) => {
  const found = new Set<THREE.Texture | null>()
  group.traverse((part) => {
    if (part instanceof THREE.Mesh) for (const m of [part.material].flat()) if (m instanceof THREE.MeshStandardMaterial) found.add(m.aoMap)
  })
  return [...found]
}

it('calculates corner shadows once for a house, whatever the light does', async () => {
  const { day, done } = start()
  const scene = built()
  day.show(world, scene, 'sonnig', noon)
  await done()
  const count = corners()
  expect(count).toBeGreaterThan(1)
  const [map, ...more] = maps(scene.group)
  expect(more).toEqual([])
  expect(map?.channel).toBe(2)
  // Handed to the graphics card.
  expect(map!.version).toBeGreaterThan(0)
  // The ground has no shadows of its own, but the same kind of material: it looks at a white place, with white ones around.
  const { data, width } = map!.image as { data: Uint8Array; width: number }
  expect(data).toContain(128)
  const { openAt } = cornerCharts(built().group)
  expect(scene.grounds.length).toBeGreaterThan(0)
  for (const { geometry } of scene.grounds) {
    const uv = geometry.getAttribute('uv2')
    for (let i = 0; i < uv.count; i++) {
      const [x, y] = [uv.getX(i) * width, uv.getY(i) * (data.length / width)].map(Math.round) as [number, number]
      expect([x, y]).toEqual([openAt.x + 1, openAt.y + 1])
      expect([[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([dx, dy]) => data[(y + dy!) * width + x + dx!])).toEqual([255, 255, 255, 255])
    }
  }
  day.show(world, scene, 'bewoelkt', noon)
  await done(2)
  expect(corners()).toBe(count)
  expect(maps(scene.group)).toEqual([map])
  // By night as well.
  day.show(world, scene, 'sonnig', { altitude: -10, azimuth: 0 })
  expect(maps(scene.group)).toEqual([map])
})

it('does not bring the shadows of an old house to a new one', async () => {
  const { day, done } = start()
  const [old, next] = [built(), built()]
  day.show(world, old, 'bewoelkt', noon)
  await done()
  const [before] = maps(old.group)
  const freed = vi.fn()
  before!.addEventListener('dispose', freed)
  // Some materials are the same for all houses.
  mode = 'silent'
  day.show(world, next, 'bewoelkt', noon)
  expect(maps(next.group)).toEqual([null])
  expect(freed).toHaveBeenCalledOnce()
  // Stopped on the way by another sky.
  const asked = corners()
  await vi.waitFor(() => expect(corners()).toBeGreaterThan(asked), 20_000)
  mode = 'ok'
  day.show(world, next, 'sonnig', noon)
  await done(2)
  const [map, ...more] = maps(next.group)
  expect(more).toEqual([])
  expect(map).not.toBeNull()
  expect(map).not.toBe(before)
})

it('keeps what is calculated when the sky changes on the way, and ends the old workers', async () => {
  const { day, done } = start()
  const scene = built()
  const points = () => jobs.flatMap((j) => (j.kind === 'corners' ? [j.points.length / 3] : []))
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  const total = sum([...cornerCharts(built().group).covered])
  answers = 3
  day.show(world, scene, 'bewoelkt', noon)
  await vi.waitFor(() => expect(delivered).toBe(3), 20_000)
  // The three are put in their place, and as many new jobs are out.
  await new Promise((resolve) => setTimeout(resolve))
  const answered = sum(points().slice(0, 3))
  const [asked, old] = [points().length, [...workers]]
  expect(old.some((w) => w.ended)).toBe(false)
  answers = Infinity
  day.show(world, scene, 'sonnig', noon)
  expect(old.every((w) => w.ended)).toBe(true)
  await done()
  expect(sum(points().slice(asked))).toBe(total - answered)
})

it('finishes the light without corner shadows when they fail, and says so', async () => {
  const { day, done, seen } = start()
  const scene = built()
  mode = 'fail'
  day.show(world, scene, 'bewoelkt', noon)
  await done()
  expect(seen.at(-1)).toEqual({ kind: 'done', share: 1, corners: 'failed' })
  expect(seen.some((p) => p.kind === 'failed')).toBe(false)
  expect(maps(scene.group)).toEqual([null])
})
