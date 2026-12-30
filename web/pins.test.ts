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
  // Remembers the colours it is filled with.
  const canvas = () => {
    const fills: unknown[] = []
    const on: Record<string, unknown> = { fill: () => fills.push(on.fillStyle) }
    const drawing = new Proxy(on, { get: (known, name: string) => known[name] ?? context[name] })
    return { fills, getContext: () => drawing }
  }
  vi.stubGlobal('document', { body, createElement: canvas })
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
  const design = (change: (house: any) => void = () => {}) => {
    const raw = testHouse()
    change(raw)
    const [plot, house] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(raw))]
    if (!plot.ok || !house.ok) throw new Error('test data')
    const world = createWorld(plot.value, house.value)
    return [world, buildScene(world, null, {}, new Looks(null, {}, new TextureStore()))] as const
  }
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, 0.05, 600)
  camera.rotation.order = 'YXZ'
  const look = (x: number, y: number, z: number, heading: number) => {
    camera.position.copy(toView([x, y, z]))
    camera.rotation.set(0, ((heading - 90) * Math.PI) / 180, 0)
  }
  look(4, 4, 101.5, 0)
  const rect = { left: 0, top: 0, width: WIDTH, height: HEIGHT }
  const canvas = { clientWidth: WIDTH, clientHeight: HEIGHT, getBoundingClientRect: () => rect }
  const pins = new Pins(canvas as HTMLCanvasElement, scene, camera)
  pins.use(...design())
  pins.show(points)
  pins.frame()
  const id = (x: number, y: number) => pins.at(x, y)?.id ?? null
  /** Icons on screen, without those that are hidden. */
  const sprites = () => {
    const found: THREE.Sprite[] = []
    scene.traverseVisible((o) => void (o instanceof THREE.Sprite && found.push(o)))
    return found
  }
  return { pins, scene, look, id, camera, design, canvas, rect, sprites }
}
const colourOf = (sprite: THREE.Sprite) => (sprite.material.map!.image as unknown as { fills: string[] }).fills[0]
/** Scale of an icon that is so many pixels high: without attenuation, a scale of 1 is as high as 1 m at a distance of 1 m. */
const pixels = (count: number, height = HEIGHT) => (count * 2 * Math.tan(Math.PI / 6)) / height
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

describe('icons on screen', () => {
  it('show the priority by their colour, each where a click finds its note', () => {
    const urgency = { '1': 'hoch', '2': 'mittel', '3': 'niedrig' } as const
    const { id, sprites } = setUp(Object.entries(urgency).map(([n, prioritaet]) => point(n, middle, { prioritaet })))
    const places = sprites().map((sprite) => [colourOf(sprite), id(600 + (0.5 - sprite.center.x) * 26, 400)])
    expect(places).toEqual([['#ff8a73', '1'], ['#ffd84d', '2'], ['#8ec5ff', '3']])
    // One above the other they would hide each other.
    const across = sprites().map((sprite) => sprite.center.x).sort((a, b) => a - b)
    expect(Math.min(across[1]! - across[0]!, across[2]! - across[1]!)).toBeGreaterThanOrEqual(1)
  })
  it('are at least 26 pixels high, also after the window has changed', () => {
    const { pins, canvas, sprites } = setUp([point('1', middle)])
    expect(sprites()[0]!.scale.x).toBeCloseTo(pixels(26), 6)
    canvas.clientHeight = 400
    pins.frame()
    expect(sprites()[0]!.scale.x).toBeCloseTo(pixels(26, 400), 6)
  })
  it('hang side by side when they are almost at the same place', () => {
    const near: StoredPoint['ort'] = { geschoss: 'eg', punkt: [9.7, 4.03], hoehe: 1.5 }
    const { sprites } = setUp([point('1', middle), point('2', near)])
    const [a, b] = sprites().map((sprite) => sprite.center.x)
    expect(Math.abs(a! - b!)).toBeGreaterThanOrEqual(1)
  })
  it('come into view when only the width of the window changes', () => {
    // At 60° upwards 3.38 m are seen to each side of 5.85 m; twice the width shows this one at 5 m, too.
    const { pins, camera, sprites } = setUp([point('1', { geschoss: 'eg', punkt: [6, 7], hoehe: 1.5 })])
    camera.aspect = 0.5
    camera.updateProjectionMatrix()
    pins.frame()
    expect(sprites()).toHaveLength(0)
    camera.aspect = 3
    camera.updateProjectionMatrix()
    pins.frame()
    expect(sprites()).toHaveLength(1)
  })
  it('are drawn over the wall they hang on instead of half inside', () => {
    const [sprite] = setUp([point('1', middle)]).sprites()
    expect([sprite!.material.depthTest, sprite!.material.sizeAttenuation]).toEqual([false, false])
  })
  it('are found where the view lies in the window', () => {
    const { pins, id, rect } = setUp([point('1', middle)])
    Object.assign(rect, { left: 100, top: 50 })
    expect([id(700, 450), id(600, 400)]).toEqual(['1', null])
    expect(pins.target(700, 450, null)).toMatchObject({ ort: { stelle: [expect.closeTo(3.85, 2), 0.15, 1.5] } })
  })
})

it('uses the walls of the design shown', () => {
  const { pins, design, id } = setUp([point('1', middle)])
  expect([pins.target(600, 400, null)!.point.x, id(600, 400)]).toEqual([expect.closeTo(9.7), '1'])
  pins.use(...design((h) => h.geschosse[0].waende.push({ id: 'neu', von: [7, 0.3], bis: [7, 7.7], staerke: 0.2 })))
  pins.show([point('1', middle)])
  pins.frame()
  expect([pins.target(600, 400, null)!.part, pins.target(600, 400, null)!.point.x, id(600, 400)]).toEqual(['neu', expect.closeTo(6.9), null])
})

it('shows where a note would hang, until told otherwise', () => {
  const { pins, sprites } = setUp([])
  expect(sprites()).toEqual([])
  const target = pins.target(600, 400, null)!
  pins.preview(target)
  expect(sprites().map((s) => s.position.toArray())).toEqual([target.point.toArray()])
  expect(sprites()[0]!.scale.x).toBeCloseTo(pixels(26), 6)
  const nearer = pins.target(600, 400, 2)!
  pins.preview(nearer)
  expect(sprites().map((s) => s.position.toArray())).toEqual([nearer.point.toArray()])
  pins.preview(null)
  expect(sprites()).toEqual([])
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
