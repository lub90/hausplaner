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
    const inside = (tag: string) => ({ closest: (selector: string) => (selector.split(', ').includes(tag) ? {} : null) })
    for (const tag of ['input', 'select', 'textarea']) {
      for (const name of ['m', 'Delete', 'Escape']) expect(keyFor(key(name, { target: inside(tag) }), true), tag).toBeNull()
    }
    expect(keyFor(key('m', { target: inside('canvas') }), true)).toBe('toggle')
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
    const tap = vi.fn((_x: number, _y: number) => true)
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
    const { taps, heading } = click(5, true)
    expect(taps).toEqual([])
    expect(heading).not.toBe(0)
  })
  it('forgives a hand that trembles', () => {
    expect(click(4, true).taps).toHaveLength(1)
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
  function start({ left = 0, top = 0, furniture = [] as object[] } = {}) {
    const house = testHouse()
    Object.assign(house.geschosse[0]!, { moebel: furniture })
    const [p, h] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(house))]
    if (!p.ok || !h.ok) throw new Error('test data')
    const built = () => buildScene(createWorld(p.value, h.value), null, {}, new Looks(null, {}, new TextureStore()))
    const size = { clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ left, top, width: 800, height: 600 }) }
    const canvas = Object.assign(new EventTarget(), size) as unknown as HTMLCanvasElement
    const camera = new THREE.PerspectiveCamera(60, 800 / 600, 0.05, 600)
    camera.rotation.order = 'YXZ'
    camera.position.copy(toView([8, 4, 101.5]))
    const scene = new THREE.Scene()
    const changed = vi.fn()
    const tool = new MeasureTool(canvas, scene, camera, changed)
    tool.use(built())
    const lineObjects = () => {
      const found: THREE.Mesh[] = []
      scene.traverse((part) => 'isLine2' in part && found.push(part as unknown as THREE.Mesh))
      return found
    }
    const lines = () => lineObjects().length
    const turn = (degrees: number) => (camera.rotation.y = (degrees * Math.PI) / 180)
    const move = (x: number, y: number) => canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: y }))
    const sprites = () => {
      const found: THREE.Sprite[] = []
      scene.traverse((part) => part instanceof THREE.Sprite && found.push(part))
      return found
    }
    return { tool, canvas, camera, move, turn, lines, lineObjects, sprites, built, changed }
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
    const { tool, canvas, turn, lines, lineObjects, sprites } = start()
    tool.switch(true)
    tool.tap(400, 300)
    turn(90)
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 400, clientY: 300 }))
    tool.frame()
    expect([tool.count, lines()]).toEqual([0, 1])
    const [line] = lineObjects()
    const { instanceStart, instanceEnd } = line!.geometry.attributes as Record<string, THREE.InterleavedBufferAttribute>
    const [north, west] = [toView([8, 7.7, 101.5]), toView([0.3, 4, 101.5])]
    const near = (v: THREE.Vector3) => v.toArray().map((c) => expect.closeTo(c, 3))
    expect(new THREE.Vector3().fromBufferAttribute(instanceStart!, 0).toArray()).toEqual(near(north))
    expect(new THREE.Vector3().fromBufferAttribute(instanceEnd!, 0).toArray()).toEqual(near(west))
    // The mark under the pointer, both ends and the text in the middle.
    expect(sprites().map((s) => s.position.toArray())).toEqual([near(west), near(north), near(west), near(north.clone().lerp(west, 0.5))])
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

  /** Two measurements from wall to wall. */
  function twice(started: ReturnType<typeof start>) {
    const { tool, turn } = started
    tool.switch(true)
    for (const side of [0, 180, 0, 180]) {
      turn(side)
      tool.tap(side ? 380 : 420, 300)
    }
    started.changed.mockClear()
    return started
  }
  it('removes the last one, then all, also from the picture', () => {
    const { tool, lines, changed } = twice(start())
    expect([tool.count, lines()]).toEqual([2, 2])
    tool.removeLast()
    expect([tool.count, lines(), changed.mock.calls.length]).toEqual([1, 1, 1])
    tool.tap(300, 300)
    tool.clear()
    tool.frame()
    // Nothing follows the pointer either.
    expect([tool.count, lines()]).toEqual([0, 0])
    tool.removeLast()
    expect(tool.count).toBe(0)
  })

  it('goes through the pointer, wherever the view lies in the window', () => {
    for (const [left, top] of [[0, 0], [100, 50]] as const) {
      const { tool, move, sprites } = start({ left, top })
      tool.switch(true)
      // 100 pixels up and 60 to the right: 7.7 m wall at 3.7 m, 60 degrees over 600 pixels.
      move(left + 460, top + 200)
      tool.frame()
      const metre = (2 * Math.tan(Math.PI / 6) * 3.7) / 600
      const [mark] = sprites()
      expect(mark!.position.toArray()).toEqual([expect.closeTo(8 + 60 * metre, 3), expect.closeTo(101.5 + 100 * metre, 3), expect.closeTo(-7.7, 3)])
    }
  })
  it('snaps to an edge a few pixels beside the pointer', () => {
    // A narrow block whose left edge is at x = 7.9, 1.2 m in front of the viewer.
    const { tool, move, sprites } = start({ furniture: [{ id: 'm', name: 'Block', art: 'block', ort: [8.2, 5.5], breite: 0.6, tiefe: 0.6, hoehe: 2.2 }] })
    tool.switch(true)
    const edge = 400 - (0.1 / 1.2) * (300 / Math.tan(Math.PI / 6))
    const at = (x: number) => {
      move(x, 300)
      tool.frame()
      return sprites()[0]!.position.toArray()
    }
    expect(at(edge - 6)).toEqual([expect.closeTo(7.9, 4), expect.anything(), expect.closeTo(-5.2, 4)])
    const right = 400 + (0.5 / 1.2) * (300 / Math.tan(Math.PI / 6))
    expect(at(right + 6)).toEqual([expect.closeTo(8.5, 4), expect.anything(), expect.closeTo(-5.2, 4)])
    expect(at(edge - 20)[2]).toBeCloseTo(-7.7, 3)
  })
  it('snaps to an edge a few pixels below the pointer', () => {
    // The back edge of the top, 1 m high and 1.8 m away, is the silhouette.
    const { tool, move, sprites } = start({ furniture: [{ id: 'm', name: 'Block', art: 'block', ort: [8.2, 5.5], breite: 0.6, tiefe: 0.6, hoehe: 1 }] })
    tool.switch(true)
    const top = 300 + (0.5 / 1.8) * (300 / Math.tan(Math.PI / 6))
    move(420, top - 6)
    tool.frame()
    expect(sprites()[0]!.position.toArray()).toEqual([expect.anything(), expect.closeTo(101, 4), expect.closeTo(-5.8, 4)])
  })
  it('shows only the start while the pointer is on it or outside the view', () => {
    const { tool, canvas, move, lines, sprites } = start()
    tool.switch(true)
    tool.tap(400, 300)
    const onlyStart = () => {
      tool.frame()
      expect([lines(), sprites().map((s) => s.position.toArray())]).toEqual([0, [toView([8, 7.7, 101.5]).toArray().map((c) => expect.closeTo(c, 3))]])
    }
    onlyStart()
    move(300, 300)
    tool.frame()
    expect(lines()).toBe(1)
    canvas.dispatchEvent(new Event('pointerleave'))
    onlyStart()
  })
  it('shows no mark when the pointer leaves the view before the first click', () => {
    const { tool, canvas, move, sprites } = start()
    tool.switch(true)
    move(400, 300)
    tool.frame()
    expect(sprites()).toHaveLength(1)
    canvas.dispatchEvent(new Event('pointerleave'))
    tool.frame()
    expect(sprites()).toHaveLength(0)
  })
  it('shows a new measurement right after the click, although nothing moves', () => {
    const { tool, move, turn, sprites } = start()
    tool.switch(true)
    tool.tap(400, 300)
    turn(180)
    move(380, 300)
    tool.frame()
    tool.tap(380, 300)
    tool.frame()
    const pixel = reachOf(60, 600, 1)
    // Text, both ends and the mark under the pointer.
    expect(sprites().map((s) => Math.round(s.scale.y / pixel)).sort((a, b) => a - b)).toEqual([9, 9, 13, 26])
  })
  it('gives texts their size at once, and hides those behind walls', () => {
    const { tool, camera, sprites } = twice(start())
    tool.switch(false)
    tool.frame()
    const pixel = reachOf(60, 600, 1)
    expect(sprites().map((s) => Math.round(s.scale.y / pixel)).sort((a, b) => a - b)).toEqual([9, 9, 9, 9, 26, 26])
    expect(sprites().every((s) => s.visible)).toBe(true)
    camera.position.copy(toView([-5, 4, 101.5]))
    tool.frame()
    expect(sprites().some((s) => s.visible)).toBe(false)
  })
})
