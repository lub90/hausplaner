import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import type { ToWorker } from './bakeworker.ts'
import { Daylight, type Progress } from './daylight.ts'
import { Looks, TextureStore } from './looks.ts'
import type { Job } from './rounds.ts'
import { buildScene } from './scene.ts'

/** What the workers were asked, and how they answer corner jobs. */
let jobs: Job[] = []
let mode: 'ok' | 'fail' | 'silent' = 'ok'
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  #ended = false
  postMessage(message: ToWorker) {
    if (!('job' in message)) return
    const { id, job } = message
    jobs.push(job)
    if (job.kind === 'corners' && mode === 'silent') return
    const size = job.kind === 'corners' ? job.points.length / 3 : (job.to - job.from) * (job.kind === 'gather' ? 3 : 1)
    const data = job.kind === 'corners' && mode === 'fail' ? { id, error: 'kaputt' } : { id, result: job.kind === 'solid' ? new Uint8Array(size) : new Float32Array(size).fill(0.5) }
    setTimeout(() => this.#ended || this.onmessage?.({ data }))
  }
  terminate = () => (this.#ended = true)
}
beforeEach(() => {
  jobs = []
  mode = 'ok'
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  vi.stubGlobal('Worker', FakeWorker)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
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
  // Everything with such a material finds its place, the ground too.
  scene.group.traverse((part) => {
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) expect(part.geometry.getAttribute('uv2')).toBeDefined()
  })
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
  // Some materials are the same for all houses.
  mode = 'silent'
  day.show(world, next, 'bewoelkt', noon)
  expect(maps(next.group)).toEqual([null])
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
