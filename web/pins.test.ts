import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import type { StoredPoint } from '../server/load.ts'
import { Looks, TextureStore } from './looks.ts'
import { iconSize, Pins } from './pins.ts'
import { buildScene, toView } from './scene.ts'

const body = { classList: { contains: vi.fn((_: string) => false) } }
beforeEach(() => {
  const context = new Proxy({ measureText: () => ({ width: 100 }) } as Record<string, unknown>, { get: (known, name: string) => known[name] ?? (() => {}), set: () => true })
  vi.stubGlobal('document', { body, createElement: () => ({ getContext: () => context }) })
})
afterEach(() => {
  vi.unstubAllGlobals()
  body.classList.contains.mockImplementation(() => false)
})

const [WIDTH, HEIGHT] = [1200, 800]
const point = (id: string, ort: StoredPoint['ort'], change: Partial<StoredPoint> = {}): StoredPoint => ({
  id, titel: id, status: 'offen', mit: ['ich'], prioritaet: 'mittel', regeln: [], varianten: [], ort, angelegt: '2026-01-01', text: '', file: `punkte/${id}.md`, revision: 'r', current: true, ...change,
})

/** Standing in the middle of the test house, looking east at the wall eg-o, 5.85 m away. */
function setUp(points: StoredPoint[]) {
  const [plot, house] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(testHouse()))]
  if (!plot.ok || !house.ok) throw new Error('test data')
  const world = createWorld(plot.value, house.value)
  const built = buildScene(world, null, {}, new Looks(null, {}, new TextureStore()))
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, 0.05, 600)
  camera.rotation.order = 'YXZ'
  const look = (x: number, y: number, z: number, heading: number) => {
    camera.position.copy(toView([x, y, z]))
    camera.rotation.set(0, ((heading - 90) * Math.PI) / 180, 0)
  }
  look(4, 4, 101.5, 0)
  const canvas = { clientWidth: WIDTH, clientHeight: HEIGHT, getBoundingClientRect: () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT }) }
  const pins = new Pins(canvas as HTMLCanvasElement, scene, camera)
  pins.use(world, built)
  pins.show(points)
  pins.frame()
  const id = (x: number, y: number) => pins.at(x, y)?.id ?? null
  return { pins, scene, look, id, camera }
}
const middle: StoredPoint['ort'] = { geschoss: 'eg', punkt: [9.7, 4], hoehe: 1.5 }

it('shows icons in their size, but never too small or too large', () => {
  const pixel = 1 / 1000
  expect(iconSize(5, pixel)).toBeCloseTo(0.04)
  expect(iconSize(0.5, pixel)).toBeCloseTo(48 * pixel)
  expect(iconSize(50, pixel)).toBeCloseTo(26 * pixel)
})

describe('clicking an icon', () => {
  it('finds it where it hangs', () => {
    const { id } = setUp([point('1', middle)])
    expect([id(600, 400), id(600, 440), id(560, 400)]).toEqual(['1', null, null])
  })
  it('finds each of several at the same spot', () => {
    const { id } = setUp(['1', '2', '3'].map((n) => point(n, middle)))
    const found = Array.from({ length: 120 }, (_, x) => id(540 + x, 400))
    expect(new Set(found.filter(Boolean))).toEqual(new Set(['1', '2', '3']))
    // In the order of the list, from left to right.
    expect(found.filter((x, i) => x && x !== found[i - 1])).toEqual(['1', '2', '3'])
  })
  it('takes the nearer one', () => {
    const { id } = setUp([point('fern', middle), point('nah', { geschoss: 'eg', punkt: [6, 4], hoehe: 1.5 })])
    expect(id(600, 400)).toBe('nah')
  })
  it('finds none behind a wall or behind the viewer', () => {
    const { id, look, pins } = setUp([point('1', middle)])
    look(14, 4, 101.5, 180)
    pins.frame()
    expect(id(600, 400)).toBeNull()
    look(4, 4, 101.5, 180)
    pins.frame()
    expect(id(600, 400)).toBeNull()
  })
  it('finds none while notes are hidden', () => {
    const { id, pins, scene } = setUp([point('1', middle)])
    const drawn = () => {
      let count = 0
      scene.traverseVisible((o) => void (count += Number(o instanceof THREE.Sprite)))
      return count
    }
    expect(drawn()).toBe(1)
    pins.visible = false
    pins.frame()
    expect([id(600, 400), drawn()]).toEqual([null, 0])
    pins.visible = true
    pins.frame()
    expect([id(600, 400), drawn()]).toEqual(['1', 1])
    // Pictures by `npm run bild` show the design only.
    body.classList.contains.mockImplementation((name) => name === 'bild')
    pins.frame()
    expect(drawn()).toBe(0)
  })
  it('leaves out points whose element is missing, and follows changes of the list', () => {
    const { id, pins } = setUp([point('weg', { bauteil: 'fehlt' })])
    expect(id(600, 400)).toBeNull()
    pins.show([point('neu', middle)])
    pins.frame()
    expect(id(600, 400)).toBe('neu')
    pins.show([])
    pins.frame()
    expect(id(600, 400)).toBeNull()
  })
})

describe('the place for a new note', () => {
  it('is the surface under the pointer', () => {
    const { pins } = setUp([])
    const found = pins.target(600, 400, null)!
    expect(found.part).toBe('eg-o')
    expect(found.ort).toEqual({ bauteil: 'eg-o', stelle: [expect.closeTo(3.85, 2), 0.15, 1.5] })
  })
  it('is in the air at the distance asked for, never behind a surface', () => {
    const { pins } = setUp([])
    expect(pins.target(600, 400, 2)).toMatchObject({ part: null, ort: { geschoss: 'eg', punkt: [6, 4], hoehe: 1.5 } })
    expect(pins.target(600, 400, 20)).toMatchObject({ part: null, ort: { geschoss: 'eg', punkt: [9.65, 4], hoehe: 1.5 } })
  })
  it('is nowhere in the sky, but in the air there', () => {
    const { pins, look } = setUp([])
    look(14, 4, 101.5, 0)
    expect(pins.target(600, 0, null)).toBeNull()
    expect(pins.target(600, 400, 2)).toMatchObject({ ort: { punkt: [16, 4], hoehe: 1.8 } })
  })
})
