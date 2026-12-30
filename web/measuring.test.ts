import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Controls } from './controls.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Looks, TextureStore } from './looks.ts'
import { keyFor, Measurements, MeasureTool, reachOf } from './measuring.ts'
import { buildScene, toView } from './scene.ts'
import type { Found } from './surfaces.ts'
import { texts } from './texts.ts'

const at = (x: number, y = 0, z = 0): Found => ({ point: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(1, 0, 0), kind: 'free' })

describe('measurements', () => {
  const ends = (m: Measurements) => m.done.map(({ from, to }) => [from.x, to.x])

  it('takes a start and an end, then the next start', () => {
    const m = new Measurements()
    m.set(at(1))
    expect([m.start!.point.x, m.done.length]).toEqual([1, 0])
    m.set(at(3))
    expect([m.start, ends(m)]).toEqual([null, [[1, 3]]])
    m.set(at(4))
    m.set(at(6))
    expect(ends(m)).toEqual([[1, 3], [4, 6]])
  })
  it('waits for another end when both clicks are on the same place', () => {
    const m = new Measurements()
    m.set(at(1))
    m.set(at(1.0004))
    expect([m.start!.point.x, m.done.length]).toEqual([1, 0])
  })
  it('cancels only the current one', () => {
    const m = new Measurements()
    for (const x of [1, 3, 4]) m.set(at(x))
    m.cancel()
    expect([m.start, ends(m)]).toEqual([null, [[1, 3]]])
  })
  it('removes the last one and keeps the current one', () => {
    const m = new Measurements()
    for (const x of [1, 3, 4, 6, 7]) m.set(at(x))
    m.removeLast()
    expect([m.start!.point.x, ends(m)]).toEqual([7, [[1, 3]]])
    m.removeLast()
    m.removeLast()
    expect(ends(m)).toEqual([])
  })
  it('removes everything', () => {
    const m = new Measurements()
    for (const x of [1, 3, 4]) m.set(at(x))
    m.clear()
    expect([m.start, m.done]).toEqual([null, []])
  })
})

describe('text of a measurement', () => {
  const text = (length: number, across: number, rise: number) => texts.measured({ length, across, rise })
  it('is in metres to the centimetre', () => {
    expect(text(9.4, 9.4, 0)).toBe('9,40 m')
    expect(text(2.6, 0, 2.6)).toBe('2,60 m')
  })
  it('names both parts of a slanted distance', () => {
    expect(text(5, 4, 3)).toBe('5,00 m (waagerecht 4,00 m, Höhe 3,00 m)')
  })
  it('leaves out a part that would read 0,00', () => {
    expect(text(4, 4, 0.004)).toBe('4,00 m')
    expect(text(4, 0.004, 4)).toBe('4,00 m')
    expect(text(4, 4, 0.006)).toContain('0,01')
  })
})

it('reaches as many pixels beside the pointer, whatever the window', () => {
  // 90 degrees: half the window is as high as it is far away.
  expect(reachOf(90, 1000, 10)).toBeCloseTo(0.02)
  expect(reachOf(90, 500, 10)).toBeCloseTo(0.04)
})

describe('keys', () => {
  const key = (name: string, more: object = {}) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null, ...more })
  it('switches with M, small or capital', () => {
    expect([keyFor(key('m'), false), keyFor(key('M'), true)]).toEqual(['toggle', 'toggle'])
  })
  it('knows Esc and Delete only while measuring', () => {
    expect([keyFor(key('Escape'), true), keyFor(key('Delete'), true)]).toEqual(['cancel', 'last'])
    expect([keyFor(key('Escape'), false), keyFor(key('Delete'), false)]).toEqual([null, null])
  })
  it('leaves shortcuts, held keys and other keys alone', () => {
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) expect(keyFor(key('m', more), true)).toBeNull()
    expect(keyFor(key('x'), true)).toBeNull()
  })
  it('leaves text fields alone', () => {
    const field = { closest: (selector: string) => (selector.includes('textarea') ? {} : null) }
    for (const name of ['m', 'Delete', 'Escape']) expect(keyFor(key(name, { target: field }), true)).toBeNull()
  })
})

describe('clicks into the view', () => {
  const canvas = () => Object.assign(new EventTarget(), { focus() {}, setPointerCapture() {}, requestPointerLock: vi.fn(async () => {}) })
  const send = (to: EventTarget, type: string, more: object = {}) => to.dispatchEvent(Object.assign(new Event(type), { buttons: 1, movementX: 0, movementY: 0, clientX: 7, clientY: 8, ...more }))
  beforeEach(() => {
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('document', { pointerLockElement: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  function click(moved: number, measuring: boolean) {
    const view = canvas()
    const controls = new Controls(view as unknown as HTMLCanvasElement)
    const tap = vi.fn()
    if (measuring) controls.tap = tap
    send(view, 'pointerdown')
    if (moved) send(view, 'pointermove', { movementX: moved })
    send(view, 'click')
    return { taps: tap.mock.calls, captured: view.requestPointerLock.mock.calls.length, heading: controls.heading }
  }
  it('sets a point instead of catching the mouse', () => {
    expect(click(0, true)).toMatchObject({ taps: [[7, 8]], captured: 0 })
    expect(click(0, false)).toMatchObject({ taps: [], captured: 1 })
  })
  it('sets no point after dragging, which turns the view', () => {
    const { taps, heading } = click(50, true)
    expect(taps).toEqual([])
    expect(heading).not.toBe(0)
  })
})

describe('the tool in the test house', () => {
  const written: string[] = []
  beforeEach(() => {
    written.length = 0
    const context = new Proxy({}, { get: (_, name) => (name === 'measureText' ? () => ({ width: 100 }) : name === 'fillText' ? (text: string) => written.push(text) : () => {}), set: () => true })
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  })
  afterEach(() => vi.unstubAllGlobals())

  /** The viewer stands in the ground floor and looks north; walls inside at 0.3 and 7.7. */
  function start() {
    const [p, h] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(testHouse()))]
    if (!p.ok || !h.ok) throw new Error('test data')
    const built = () => buildScene(createWorld(p.value, h.value), null, {}, new Looks(null, {}, new TextureStore()))
    const size = { clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) }
    const canvas = Object.assign(new EventTarget(), size) as unknown as HTMLCanvasElement
    const camera = new THREE.PerspectiveCamera(60, 800 / 600, 0.05, 600)
    camera.rotation.order = 'YXZ'
    camera.position.copy(toView([8, 4, 101.5]))
    const scene = new THREE.Scene()
    const changed = vi.fn()
    const tool = new MeasureTool(canvas, scene, camera, changed)
    tool.use(built())
    const lines = () => {
      let count = 0
      scene.traverse((part) => (count += Number('isLine2' in part)))
      return count
    }
    const turn = (degrees: number) => (camera.rotation.y = (degrees * Math.PI) / 180)
    return { tool, canvas, turn, lines, built, changed }
  }

  it('measures from wall to wall while the viewer turns in between', () => {
    const { tool, turn, lines } = start()
    tool.switch(true)
    tool.tap(400, 300)
    turn(180)
    tool.tap(404, 303)
    tool.frame()
    expect([tool.count, lines()]).toEqual([1, 1])
    // 8 m along: the window there ends at 0.15 + 8.5, so the glass in the middle of the wall is met.
    expect(written.at(-1)).toMatch(/^7,5\d m$/)
  })
  it('shows the distance under the pointer before the second click', () => {
    const { tool, canvas, turn, lines } = start()
    tool.switch(true)
    tool.tap(400, 300)
    turn(90)
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 400, clientY: 300 }))
    tool.frame()
    expect([tool.count, lines()]).toEqual([0, 1])
    // From (8, 7.7) to the west wall at (0.3, 4).
    expect(written.at(-1)).toBe('8,54 m')
    tool.cancel()
    tool.frame()
    expect(lines()).toBe(0)
  })
  it('sets nothing while it is off, and keeps what was measured when switched off', () => {
    const { tool, turn, lines } = start()
    tool.tap(400, 300)
    tool.tap(300, 300)
    expect(tool.count).toBe(0)
    tool.switch(true)
    tool.tap(400, 300)
    turn(180)
    tool.tap(400, 300)
    tool.tap(300, 300)
    tool.switch(false)
    tool.frame()
    expect([tool.count, lines()]).toEqual([1, 1])
  })
  it('forgets everything with another scene, and tells the page', () => {
    const { tool, turn, lines, built, changed } = start()
    tool.switch(true)
    tool.tap(400, 300)
    turn(180)
    tool.tap(400, 300)
    changed.mockClear()
    tool.use(built())
    tool.frame()
    expect([tool.count, lines(), changed.mock.calls.length]).toEqual([0, 0, 1])
    // It measures on in the new scene.
    tool.tap(400, 300)
    turn(0)
    tool.tap(400, 300)
    expect(tool.count).toBe(1)
  })
})
