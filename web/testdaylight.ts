import * as THREE from 'three'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import type { ToWorker } from './bakeworker.ts'
import { Daylight, type Progress } from './daylight.ts'
import { Looks, TextureStore } from './looks.ts'
import type { Job, Light } from './rounds.ts'
import { buildScene } from './scene.ts'

// For tests of `Daylight`: workers that answer at once, with the same value everywhere.

/** What every gathered point gets, from daylight and from lamps. */
export const DAY = 0.5
export const LAMPS = 0.25

export const fake = {
  /** What the workers were asked, and for which light. */
  jobs: [] as { job: Job; lamps: boolean }[],
  /** The light each worker was made for. */
  lights: [] as Light[],
  /** Rounds of lamplight that are answered before `lamps` counts. */
  lampRounds: 0,
  /** How they answer corner jobs. */
  corners: 'ok' as 'ok' | 'fail' | 'silent',
  /** Corner jobs still answered before the workers fall silent. */
  answers: Infinity,
  /** How many corner jobs were answered. */
  delivered: 0,
  workers: [] as FakeWorker[],
  /** Lets the jobs fail that got no answer because of 'silent'. */
  waiting: [] as (() => void)[],
  /** How they answer jobs for the light of lamps. */
  lamps: 'ok' as 'ok' | 'fail' | 'silent',
  day: 'ok' as 'ok' | 'fail' | 'silent',
}
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  ended = false
  #lamps = false
  constructor() {
    fake.workers.push(this)
  }
  postMessage(message: ToWorker) {
    if (!('job' in message)) {
      fake.lights.push(message.light)
      return void (this.#lamps = message.light.lamps !== undefined)
    }
    const { id, job } = message
    fake.jobs.push({ job, lamps: this.#lamps })
    const mode = job.kind === 'corners' ? fake.corners : this.#lamps ? (job.kind !== 'gather' || job.round < fake.lampRounds) && fake.lampRounds ? 'ok' : fake.lamps : fake.day
    if (mode === 'silent') fake.waiting.push(() => this.onmessage?.({ data: { id, error: 'kaputt' } }))
    if (mode === 'silent' || (job.kind === 'corners' && fake.answers-- <= 0)) return
    const size = job.kind === 'corners' ? job.points.length / 3 : (job.to - job.from) * (job.kind === 'gather' || job.kind === 'lamps' ? 3 : 1)
    const value = job.kind === 'lamps' ? 0 : job.kind === 'gather' && this.#lamps ? LAMPS : DAY
    const data = mode === 'fail' ? { id, error: 'kaputt' } : { id, result: job.kind === 'solid' ? new Uint8Array(size) : new Float32Array(size).fill(value) }
    setTimeout(() => {
      if (this.ended) return
      this.onmessage?.({ data })
      if (job.kind === 'corners') fake.delivered++
    })
  }
  terminate = () => (this.ended = true)
}

export function useFakeWorkers() {
  beforeEach(() => {
    Object.assign(fake, { jobs: [], lights: [], waiting: [], lampRounds: 0, corners: 'ok', answers: Infinity, delivered: 0, workers: [], lamps: 'ok', day: 'ok' })
    const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
    vi.stubGlobal('Worker', FakeWorker)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    // A failed test would otherwise go on calculating into the next one.
    for (const w of fake.workers) w.terminate()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
}

const plot = parsePlot(JSON.stringify(testPlot()))
export function worldOf(change: (house: any) => void = () => {}) {
  const raw = testHouse()
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  if (!plot.ok || !house.ok) throw new Error('test data')
  return createWorld(plot.value, house.value)
}
export const builtOf = (world: ReturnType<typeof worldOf>) => buildScene(world, null, {}, new Looks(null, {}, new TextureStore()))
export const noon = { altitude: 40, azimuth: 180 }
export const midnight = { altitude: -10, azimuth: 0 }

export function start() {
  const seen: Progress[] = []
  const view = { toneMappingExposure: 1, render() {} }
  const day = new Daylight(view as unknown as THREE.WebGLRenderer, new THREE.Scene(), (p) => seen.push(p))
  const done = (count = 1) => vi.waitFor(() => expect(seen.filter((p) => p.kind === 'done')).toHaveLength(count), 20_000)
  return { day, seen, done, view }
}
